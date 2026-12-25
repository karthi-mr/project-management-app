"""Projects with thousands of issues: every issue can be loaded, and quickly."""
from conftest import fails, ok
from sqlalchemy import event

from app.database import SessionLocal, engine
from app.models import Comment, Issue


def fill(project, user_id, count):
    with SessionLocal() as db:
        db.add_all([
            Issue(project_id=project["id"], number=n, title=f"Task {n}", position=float(n % 7), reporter_id=user_id,
                  comments=[Comment(author_id=user_id, body="Hi")] if n % 500 == 0 else [])
            for n in range(1, count + 1)
        ])
        db.commit()


def test_every_issue_of_a_large_project_can_be_loaded(workspace):
    ws = workspace()
    project = ws.project("BIG")
    fill(project, ws.admin.id, 2300)
    path = f"/api/issues?project_id={project['id']}&limit=1000"
    pages = [ok(ws.admin.api.get(f"{path}&offset={offset}")) for offset in (0, 1000, 2000)]
    assert [len(p) for p in pages] == [1000, 1000, 300]
    assert len({i["id"] for page in pages for i in page}) == 2300  # none missing, none twice
    assert sum(i["comment_count"] for page in pages for i in page) == 4
    fails(ws.admin.api.get(f"{path}&offset=-1"), 422)
    brief = ok(ws.admin.api.get(f"{path}&brief=true"))
    assert len(brief) == 1000 and set(brief[0]) == {"id", "key", "title", "status", "due_date"}


def test_listing_issues_does_not_query_once_per_issue(workspace):
    ws = workspace()
    project = ws.project("FAST")
    fill(project, ws.admin.id, 300)
    queries = []
    listener = lambda *args: queries.append(args[2])  # noqa: E731
    event.listen(engine, "before_cursor_execute", listener)
    try:
        assert len(ok(ws.admin.api.get(f"/api/issues?project_id={project['id']}&limit=1000"))) == 300
    finally:
        event.remove(engine, "before_cursor_execute", listener)
    assert len(queries) < 40, f"{len(queries)} queries"
