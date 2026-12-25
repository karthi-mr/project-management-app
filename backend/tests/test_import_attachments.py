"""Attachments on issues and features, and importing work from Excel, CSV, Jira and Trello."""
import io
import json
import zipfile

from conftest import fails, ok

PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"


def upload(person, kind, item_id, name, data):
    return person.api.client.post(f"/api/{kind}/{item_id}/attachments", params={"name": name}, content=data,
                                  headers={"Authorization": f"Bearer {person.api.token}"})


def setup(ws):
    project = ws.project("ATT")
    viewer = ws.add_person(full_name="Vic Viewer")
    ok(ws.admin.api.post(f"/api/projects/{project['id']}/members", {"user_id": viewer.id, "role": "viewer"}))
    issue = ok(ws.admin.api.post("/api/issues", {"project_id": project["id"], "title": "Contract"}), 201)
    feature = ok(ws.admin.api.post(f"/api/projects/{project['id']}/features", {"title": "Billing"}), 201)
    return project, viewer, issue, feature


# ───────────── Attachments ─────────────


def test_attach_download_and_remove(workspace):
    ws = workspace()
    project, viewer, issue, feature = setup(ws)
    added = ok(upload(ws.admin, "issues", issue["id"], "Signed contract.pdf", PDF), 201)
    assert added["filename"] == "Signed contract.pdf" and added["content_type"] == "application/pdf"
    assert [a["id"] for a in ok(viewer.api.get(f"/api/issues/{issue['id']}/attachments"))] == [added["id"]]
    response = viewer.api.get(f"/api/attachments/{added['id']}/download")
    assert response.status_code == 200 and response.content == PDF
    assert response.headers["content-disposition"].startswith("attachment;")
    assert response.headers["x-content-type-options"] == "nosniff"
    fails(upload(viewer, "issues", issue["id"], "x.pdf", PDF), 403)  # viewers can read, not add
    fails(viewer.api.delete(f"/api/attachments/{added['id']}"), 403)
    ok(ws.admin.api.delete(f"/api/attachments/{added['id']}"), 204)
    assert ok(ws.admin.api.get(f"/api/issues/{issue['id']}/attachments")) == []
    docx = ok(upload(ws.admin, "features", feature["id"], "Spec.docx", _zip({"word/document.xml": "<w/>"})), 201)
    assert ok(ws.admin.api.get(f"/api/features/{feature['id']}/attachments"))[0]["id"] == docx["id"]


def test_only_real_documents_are_accepted(workspace):
    ws = workspace()
    project, viewer, issue, feature = setup(ws)
    fails(upload(ws.admin, "issues", issue["id"], "fake.pdf", b"<html>not a pdf</html>"), 415, "real .pdf")
    fails(upload(ws.admin, "issues", issue["id"], "page.html", b"<script>alert(1)</script>"), 415)
    fails(upload(ws.admin, "issues", issue["id"], "tool.exe", b"MZ\x90\x00"), 415)
    fails(upload(ws.admin, "issues", issue["id"], "picture.svg", b"<svg onload=alert(1)>"), 415)
    fails(upload(ws.admin, "issues", issue["id"], "empty.txt", b""), 422)
    fails(upload(ws.admin, "issues", issue["id"], "big.txt", b"a" * (20 * 1024 * 1024 + 1)), 413)
    ok(upload(ws.admin, "issues", issue["id"], "notes.txt", "Héllo, notes".encode()), 201)
    ok(upload(ws.admin, "issues", issue["id"], "../../etc/passwd.csv", b"a,b\n1,2"), 201)
    names = [a["filename"] for a in ok(ws.admin.api.get(f"/api/issues/{issue['id']}/attachments"))]
    assert "passwd.csv" in names  # folders are stripped from names


def test_attachments_are_private(workspace):
    ws, other = workspace(), workspace()
    project, viewer, issue, feature = setup(ws)
    added = ok(upload(ws.admin, "issues", issue["id"], "secret.pdf", PDF), 201)
    assert other.admin.api.get(f"/api/attachments/{added['id']}/download").status_code in (403, 404)
    assert other.admin.api.get(f"/api/issues/{issue['id']}/attachments").status_code in (403, 404)
    assert ws.admin.api.client.get(f"/api/attachments/{added['id']}/download").status_code == 401


# ───────────── Import ─────────────


def preview(person, name, data, project_id=None):
    params = {"name": name}
    if project_id:
        params["project_id"] = project_id
    return person.api.client.post("/api/import/preview", params=params, content=data,
                                  headers={"Authorization": f"Bearer {person.api.token}"})


def run(person, project_id, prev, **extra):
    body = {"upload": prev["upload"], "mapping": prev["mapping"], "statuses": prev["status_guess"],
            "people": prev["people_guess"], **extra}
    return person.api.post(f"/api/projects/{project_id}/import", body)


def issues_of(person, project_id):
    return ok(person.api.get(f"/api/issues?project_id={project_id}&limit=500"))


def test_csv_from_a_spreadsheet(workspace):
    ws = workspace()
    dana = ws.add_person(full_name="Dana Lee")
    project = ws.project("IMP")
    csv = (f"Task name,Status,Assigned to,Due date,Priority,Tags,Notes\n"
           f"Write onboarding guide,In Progress,{dana.username}@example.com,03/04/2027,High,\"docs, ux\",First draft\n"
           f"Fix login bug,Done,Dana Lee,15/01/2027,Critical,auth,\n"
           f",Open,,,,,a row without a title\n").encode()
    prev = ok(preview(ws.admin, "tasks.csv", csv, project["id"]))
    assert prev["source"] == "csv" and prev["total"] == 3
    assert prev["mapping"]["title"] == "Task name" and prev["mapping"]["assignee"] == "Assigned to"
    assert prev["mapping"]["due_date"] == "Due date" and prev["mapping"]["labels"] == "Tags"
    assert prev["status_guess"]["In Progress"] == "in_progress" and prev["status_guess"]["Done"] == "done"
    assert prev["people_guess"]["Dana Lee"] == dana.id
    result = ok(run(ws.admin, project["id"], prev))
    assert result["issues"] == 2 and result["skipped"] == [{"row": 4, "reason": "no title"}]
    assert result["members_added"] == ["Dana Lee"]
    issues = {i["title"]: i for i in issues_of(ws.admin, project["id"])}
    guide = issues["Write onboarding guide"]
    assert guide["status"] == "in_progress" and guide["priority"] == "high" and guide["due_date"] == "2027-04-03"
    assert guide["assignee"]["id"] == dana.id and set(guide["labels"]) == {"docs", "ux"}
    assert issues["Fix login bug"]["priority"] == "urgent" and issues["Fix login bug"]["status"] == "done"
    # The uploaded file is gone once it has been imported.
    fails(run(ws.admin, project["id"], prev), 404)


def test_jira_export_with_epics_sprints_and_estimates(workspace):
    ws = workspace()
    project = ws.project("JRA")
    rows = [
        "Summary,Issue key,Issue id,Issue Type,Status,Priority,Assignee,Labels,Labels,Custom field (Epic Link),Sprint,Original Estimate,Due Date",
        "Checkout,SHOP-1,10001,Epic,To Do,Medium,,,,,,,",
        "Card payments,SHOP-2,10002,Story,In Progress,Major,,payments,web,SHOP-1,Sprint 1,14400,20/Nov/26 10:00 AM",
        "Refund crash,SHOP-3,10003,Bug,Selected for Development,Blocker,,payments,,SHOP-1,\"Sprint 1, Sprint 2\",3600,",
    ]
    prev = ok(preview(ws.admin, "Jira.csv", "\n".join(rows).encode(), project["id"]))
    assert prev["source"] == "jira" and prev["mapping"]["feature"] == "Custom field (Epic Link)"
    assert prev["mapping"]["milestone"] == "Sprint" and prev["mapping"]["key"] == "Issue key"
    result = ok(run(ws.admin, project["id"], prev))
    assert (result["issues"], result["features"], result["milestones"]) == (2, 1, 2)
    issues = {i["title"]: i for i in issues_of(ws.admin, project["id"])}
    card = issues["Card payments"]
    assert card["type"] == "story" and card["estimate_hours"] == 4 and card["due_date"] == "2026-11-20"
    assert set(card["labels"]) == {"payments", "web"} and "Imported from Jira: SHOP-2" in card["description"]
    assert issues["Refund crash"]["type"] == "bug" and issues["Refund crash"]["priority"] == "urgent"
    feature = next(f for f in ok(ws.admin.api.get(f"/api/projects/{project['id']}/features")) if f["title"] == "Checkout")
    assert card["feature_id"] == feature["id"] and issues["Refund crash"]["feature_id"] == feature["id"]
    milestones = {m["name"] for m in ok(ws.admin.api.get(f"/api/projects/{project['id']}/milestones"))}
    assert {"Sprint 1", "Sprint 2"} <= milestones


def test_trello_board(workspace):
    ws = workspace()
    sam = ws.add_person(full_name="Sam Carter")
    project = ws.project("TRL")
    board = {
        "name": "Website", "lists": [{"id": "l1", "name": "To Do"}, {"id": "l2", "name": "Doing"}, {"id": "l3", "name": "Old", "closed": True}],
        "members": [{"id": "m1", "fullName": "Sam Carter", "username": "samc"}],
        "labels": [{"id": "b1", "name": "Design"}],
        "cards": [
            {"id": "c1", "idShort": 1, "name": "Home page", "desc": "Hero and menu", "idList": "l2", "idLabels": ["b1"], "idMembers": ["m1"], "due": "2027-01-10T12:00:00.000Z"},
            {"id": "c2", "idShort": 2, "name": "Archived card", "idList": "l1", "closed": True},
            {"id": "c3", "idShort": 3, "name": "In an archived list", "idList": "l3"},
        ],
        "checklists": [{"idCard": "c1", "checkItems": [{"name": "Logo", "pos": 1}, {"name": "Menu", "pos": 2}]}],
    }
    prev = ok(preview(ws.admin, "board.json", json.dumps(board).encode(), project["id"]))
    assert prev["source"] == "trello" and prev["total"] == 1 and prev["has_checklists"]
    assert prev["mapping"]["status"] == "List" and prev["people_guess"]["Sam Carter"] == sam.id
    ok(run(ws.admin, project["id"], prev))
    issue = issues_of(ws.admin, project["id"])[0]
    assert issue["title"] == "Home page" and issue["status"] == "in_progress" and issue["labels"] == ["design"]
    assert issue["due_date"] == "2027-01-10" and issue["assignee"]["id"] == sam.id
    detail = ok(ws.admin.api.get(f"/api/issues/{issue['id']}"))
    assert [c["text"] for c in detail["checklist"]] == ["Logo", "Menu"]


def test_excel_file(workspace):
    ws = workspace()
    project = ws.project("XLS")
    prev = ok(preview(ws.admin, "plan.xlsx", _xlsx([["Title", "Due date", "Estimate"], ["Prepare launch", 46388, "2d"]]), project["id"]))
    assert prev["source"] == "excel" and prev["sample"][0]["Due date"] == "2027-01-01"
    ok(run(ws.admin, project["id"], prev))
    issue = issues_of(ws.admin, project["id"])[0]
    assert issue["title"] == "Prepare launch" and issue["due_date"] == "2027-01-01" and issue["estimate_hours"] == 16


def test_import_errors_and_permissions(workspace):
    ws, other = workspace(), workspace()
    project = ws.project("ERR")
    viewer = ws.add_person()
    ok(ws.admin.api.post(f"/api/projects/{project['id']}/members", {"user_id": viewer.id, "role": "viewer"}))
    fails(preview(ws.admin, "old.xls", b"\xd0\xcf\x11\xe0"), 422, ".xlsx")
    fails(preview(ws.admin, "empty.csv", b""), 422)
    fails(preview(ws.admin, "header.csv", b"Title,Status\n"), 422, "header row")
    fails(preview(ws.admin, "x.json", b'{"hello": 1}'), 422, "Trello")
    prev = ok(preview(ws.admin, "t.csv", b"Title\nOne\n"))
    fails(run(ws.admin, project["id"], prev, mapping={"title": None}), 422, "title")
    fails(run(viewer, project["id"], prev), 403)
    other_project = other.project("OTH")
    fails(run(other.admin, other_project["id"], prev), 404)  # someone else's upload
    assert other.admin.api.post(f"/api/projects/{project['id']}/import", {"upload": prev["upload"], "mapping": {"title": "Title"}}).status_code in (403, 404)


# ───────────── Helpers ─────────────


def _zip(files: dict) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        for name, text in files.items():
            z.writestr(name, text)
    return buffer.getvalue()


def _xlsx(rows) -> bytes:
    """A minimal real .xlsx: shared strings, one sheet, and a date style for numbers in column B."""
    strings = []

    def cell(ref, value):
        if isinstance(value, (int, float)):
            return f'<c r="{ref}" s="1"><v>{value}</v></c>'
        strings.append(value)
        return f'<c r="{ref}" t="s"><v>{len(strings) - 1}</v></c>'

    sheet_rows = "".join(
        f'<row r="{r + 1}">' + "".join(cell(f"{chr(65 + c)}{r + 1}", v) for c, v in enumerate(row)) + "</row>"
        for r, row in enumerate(rows)
    )
    main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    rel = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    return _zip({
        "[Content_Types].xml": "<Types/>",
        "xl/workbook.xml": f'<workbook {main} {rel}><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                                      '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml": f"<worksheet {main}><sheetData>{sheet_rows}</sheetData></worksheet>",
        "xl/sharedStrings.xml": f"<sst {main}>" + "".join(f"<si><t>{s}</t></si>" for s in strings) + "</sst>",
        "xl/styles.xml": f'<styleSheet {main}><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    })
