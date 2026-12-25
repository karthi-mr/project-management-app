"""Reading other tools' exports so a company can bring its work into Trackly.

Supported: Excel (.xlsx), CSV (from Excel, Google Sheets, Asana, Monday …), Jira's CSV export and
Trello's JSON export. Everything is turned into one simple table (columns + rows); the import then
maps columns to Trackly fields. Only the standard library is used: an .xlsx file is a zip of XML.
"""
import csv
import io
import json
import re
import zipfile
from datetime import date, datetime, timedelta
from xml.etree import ElementTree

MAX_ROWS = 5000
MAX_BYTES = 10 * 1024 * 1024

FIELDS = {
    "title": "Title",
    "description": "Description",
    "type": "Type",
    "status": "Status",
    "priority": "Priority",
    "assignee": "Assignee",
    "due_date": "Due date",
    "start_date": "Start date",
    "estimate_hours": "Estimate (hours)",
    "labels": "Labels",
    "feature": "Feature (epic)",
    "milestone": "Milestone (sprint / version)",
    "key": "Original ID",
}

# Column names other tools use for each field, most specific first.
SYNONYMS = {
    "title": ["summary", "title", "task name", "task", "name", "card name", "subject", "issue", "item"],
    "description": ["description", "details", "notes", "desc", "body"],
    "type": ["issue type", "type", "category", "kind"],
    "status": ["status", "state", "list", "stage", "column", "section/column", "section"],
    "priority": ["priority", "importance", "severity"],
    "assignee": ["assignee", "assigned to", "assignee name", "owner", "responsible", "members", "member", "assigned"],
    "due_date": ["due date", "due", "deadline", "due on", "end date", "finish date", "target date"],
    "start_date": ["start date", "start", "start on", "begin date"],
    "estimate_hours": ["original estimate", "time original estimate", "estimate", "estimated hours", "hours", "time estimate", "story points"],
    "labels": ["labels", "label", "tags", "tag"],
    "feature": ["custom field (epic link)", "epic link", "epic", "epic name", "parent summary", "feature", "parent"],
    "milestone": ["sprint", "fix version/s", "fix versions", "fix version", "milestone", "release", "version"],
    "key": ["issue key", "key", "id", "task id", "card id"],
}


class ImportError_(ValueError):
    """A file that cannot be read; the message is shown to the person."""


# ───────────── Reading files ─────────────


def read_file(filename: str, data: bytes) -> dict:
    """{"source", "columns", "rows" (list of dicts), "extra" (per-row data such as Trello checklists)}"""
    if len(data) > MAX_BYTES:
        raise ImportError_("The file is larger than 10 MB. Split it into smaller files.")
    name = filename.lower()
    if name.endswith(".json"):
        return _trello(data)
    if name.endswith(".xlsx") or data[:4] == b"PK\x03\x04":
        table = _xlsx(data)
    elif name.endswith(".xls"):
        raise ImportError_("Old .xls files are not supported. In Excel choose File → Save as → .xlsx (or CSV) and import that.")
    else:
        table = _csv(data)
    columns, rows = _to_rows(table)
    source = "jira" if {"summary", "issue key"} <= {c.lower() for c in columns} else ("excel" if name.endswith(".xlsx") else "csv")
    return {"source": source, "columns": columns, "rows": rows, "extra": [{} for _ in rows]}


def _csv(data: bytes) -> list[list[str]]:
    for encoding in ("utf-8-sig", "utf-16", "cp1252"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ImportError_("The file's text could not be read. Save it as CSV UTF-8.")
    sample = text[:5000]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    return [row for row in csv.reader(io.StringIO(text), dialect)]


def _xlsx(data: bytes) -> list[list[str]]:
    try:
        book = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ImportError_("This does not look like an Excel .xlsx file.")
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    shared = []
    if "xl/sharedStrings.xml" in book.namelist():
        root = ElementTree.fromstring(book.read("xl/sharedStrings.xml"))
        for si in root.findall("m:si", ns):
            shared.append("".join(t.text or "" for t in si.iter("{%s}t" % ns["m"])))
    # The first sheet, in workbook order.
    sheet = "xl/worksheets/sheet1.xml"
    try:
        rels = ElementTree.fromstring(book.read("xl/_rels/workbook.xml.rels"))
        wb = ElementTree.fromstring(book.read("xl/workbook.xml"))
        first = wb.find("m:sheets/m:sheet", ns)
        rid = first.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
        for rel in rels:
            if rel.get("Id") == rid:
                target = rel.get("Target").lstrip("/")
                sheet = target if target.startswith("xl/") else "xl/" + target
    except (KeyError, AttributeError, ElementTree.ParseError):
        pass
    if sheet not in book.namelist():
        raise ImportError_("The Excel file has no worksheet.")
    dates = _date_styles(book, ns)
    root = ElementTree.fromstring(book.read(sheet))
    table = []
    for row in root.iter("{%s}row" % ns["m"]):
        values: dict[int, str] = {}
        for cell in row.findall("m:c", ns):
            ref = cell.get("r", "")
            col = _column_index(re.sub(r"\d", "", ref)) if ref else len(values)
            kind, style = cell.get("t"), cell.get("s")
            v = cell.find("m:v", ns)
            if kind == "s" and v is not None:
                text = shared[int(v.text)] if v.text and int(v.text) < len(shared) else ""
            elif kind == "inlineStr":
                text = "".join(t.text or "" for t in cell.iter("{%s}t" % ns["m"]))
            elif v is not None and v.text is not None:
                text = v.text
                if kind is None and style is not None and int(style) in dates:
                    try:
                        text = (datetime(1899, 12, 30) + timedelta(days=float(text))).date().isoformat()
                    except (ValueError, OverflowError):
                        pass
                elif kind is None and re.fullmatch(r"-?\d+\.0+", text):
                    text = text.split(".")[0]
            else:
                text = ""
            values[col] = text
        if values:
            width = max(values) + 1
            table.append([values.get(i, "") for i in range(width)])
    return table


def _date_styles(book, ns) -> set[int]:
    """Indexes of cell styles that format numbers as dates (Excel stores dates as day numbers)."""
    if "xl/styles.xml" not in book.namelist():
        return set()
    root = ElementTree.fromstring(book.read("xl/styles.xml"))
    custom = {}
    for fmt in root.findall("m:numFmts/m:numFmt", ns):
        custom[int(fmt.get("numFmtId"))] = fmt.get("formatCode", "").lower()
    builtin_dates = set(range(14, 23)) | {45, 46, 47}
    out = set()
    for i, xf in enumerate(root.findall("m:cellXfs/m:xf", ns)):
        num = int(xf.get("numFmtId", 0))
        code = custom.get(num, "")
        if num in builtin_dates or (code and re.search(r"[dmy]", re.sub(r'"[^"]*"|\[[^\]]*\]', "", code)) and "0.0" not in code):
            out.add(i)
    return out


def _column_index(letters: str) -> int:
    n = 0
    for ch in letters.upper():
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def _to_rows(table: list[list[str]]) -> tuple[list[str], list[dict]]:
    table = [r for r in table if any(str(c).strip() for c in r)]
    if not table:
        raise ImportError_("The file is empty.")
    header = [str(c).strip() for c in table[0]]
    if not any(header):
        raise ImportError_("The first row must hold the column names.")
    # Repeated column names (Jira writes one "Labels" column per label) are joined into one.
    columns, positions = [], {}
    for i, name in enumerate(header):
        name = name or f"Column {i + 1}"
        positions.setdefault(name, []).append(i)
        if name not in columns:
            columns.append(name)
    rows = []
    for raw in table[1:]:
        row = {}
        for name in columns:
            parts = [str(raw[i]).strip() for i in positions[name] if i < len(raw) and str(raw[i]).strip()]
            row[name] = ", ".join(parts)
        rows.append(row)
    if len(rows) > MAX_ROWS:
        raise ImportError_(f"The file has {len(rows)} rows; at most {MAX_ROWS} can be imported at once. Split it into smaller files.")
    if not rows:
        raise ImportError_("The file only has a header row, no tasks.")
    return columns, rows


def _trello(data: bytes) -> dict:
    try:
        board = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ImportError_("This is not a valid JSON file.")
    if not isinstance(board, dict) or "cards" not in board or "lists" not in board:
        raise ImportError_("This JSON is not a Trello board export. In Trello open the board menu → Print, export and share → Export as JSON.")
    lists = {l["id"]: l.get("name", "") for l in board.get("lists", [])}
    closed_lists = {l["id"] for l in board.get("lists", []) if l.get("closed")}
    members = {m["id"]: m.get("fullName") or m.get("username") or "" for m in board.get("members", [])}
    labels = {l["id"]: l.get("name") or l.get("color") or "" for l in board.get("labels", [])}
    checklists: dict[str, list[str]] = {}
    for cl in board.get("checklists", []):
        items = [i.get("name", "") for i in sorted(cl.get("checkItems", []), key=lambda i: i.get("pos", 0))]
        checklists.setdefault(cl.get("idCard"), []).extend(x for x in items if x)
    columns = ["Name", "Description", "List", "Labels", "Members", "Due", "Start", "Card ID"]
    rows, extra = [], []
    for card in board["cards"]:
        if card.get("closed") or card.get("idList") in closed_lists:
            continue  # archived cards stay behind
        list_name = lists.get(card.get("idList"), "")
        rows.append({
            "Name": card.get("name", ""),
            "Description": card.get("desc", ""),
            "List": "Done" if card.get("dueComplete") and not list_name else list_name,
            "Labels": ", ".join(x for x in (labels.get(i, "") for i in card.get("idLabels", [])) if x),
            "Members": ", ".join(x for x in (members.get(i, "") for i in card.get("idMembers", [])) if x),
            "Due": (card.get("due") or "")[:10],
            "Start": (card.get("start") or "")[:10],
            "Card ID": card.get("idShort") and f"#{card['idShort']}" or card.get("id", ""),
        })
        extra.append({"checklist": checklists.get(card.get("id"), [])[:100], "done": bool(card.get("dueComplete"))})
    if not rows:
        raise ImportError_("The Trello board has no open cards.")
    if len(rows) > MAX_ROWS:
        raise ImportError_(f"The board has {len(rows)} cards; at most {MAX_ROWS} can be imported at once.")
    return {"source": "trello", "columns": columns, "rows": rows, "extra": extra, "board": board.get("name", "")}


# ───────────── Understanding values ─────────────


def suggest_mapping(columns: list[str]) -> dict[str, str | None]:
    lower = {c.lower().strip(): c for c in columns}
    mapping, used = {}, set()
    for field, names in SYNONYMS.items():
        mapping[field] = None
        for name in names:
            if name in lower and lower[name] not in used:
                mapping[field] = lower[name]
                used.add(lower[name])
                break
    if mapping["title"] is None and columns:
        mapping["title"] = columns[0]
    return mapping


STATUS_WORDS = [
    ("done", ["done", "closed", "complete", "completed", "resolved", "finished", "released", "shipped", "fixed"]),
    ("in_review", ["review", "in review", "code review", "qa", "testing", "test", "verify", "ready for review"]),
    ("in_progress", ["in progress", "doing", "progress", "started", "working", "wip", "development", "in development", "active"]),
    ("backlog", ["backlog", "icebox", "later", "someday", "ideas"]),
    ("todo", ["to do", "todo", "open", "new", "selected for development", "ready", "planned", "next", "not started"]),
]


def suggest_status(value: str, keys: list[str]) -> str:
    v = value.strip().lower()
    if not v:
        return "todo" if "todo" in keys else keys[0]
    if v in keys:
        return v
    for key, words in STATUS_WORDS:
        if key in keys and (v in words or any(w in v for w in words if len(w) > 3)):
            return key
    return "todo" if "todo" in keys else keys[0]


def priority_of(value: str) -> str:
    v = value.strip().lower()
    if v in ("highest", "blocker", "critical", "urgent", "p0", "1", "very high", "showstopper"):
        return "urgent"
    if v in ("high", "major", "p1", "2", "important"):
        return "high"
    if v in ("low", "minor", "lowest", "trivial", "p3", "p4", "4", "5", "very low"):
        return "low"
    return "medium"


def type_of(value: str) -> str:
    v = value.strip().lower()
    if any(w in v for w in ("bug", "defect", "incident", "problem")):
        return "bug"
    if "epic" in v:
        return "epic"
    if "story" in v or "feature" in v or "improvement" in v:
        return "story"
    return "task"


DATE_FORMATS = [
    "%Y-%m-%d", "%Y/%m/%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y", "%d-%m-%y",
    "%m/%d/%Y", "%m-%d-%Y", "%m/%d/%y", "%d/%b/%y", "%d/%b/%Y", "%d-%b-%Y", "%d-%b-%y", "%d %b %Y", "%d %B %Y",
    "%b %d, %Y", "%B %d, %Y", "%b %d %Y", "%Y%m%d",
]


def date_of(value: str, day_first: bool = True) -> date | None:
    v = value.strip()
    if not v:
        return None
    # Drop a time part: "2026-11-20T10:00:00Z", "20/Nov/26 10:00 AM", "11/20/2026 9:30".
    v = re.split(r"[T ](?=\d{1,2}:\d{2})", v)[0].strip()
    if re.fullmatch(r"\d{5}(\.\d+)?", v):  # an Excel day number left as text
        try:
            return (datetime(1899, 12, 30) + timedelta(days=float(v))).date()
        except OverflowError:
            return None
    formats = DATE_FORMATS if day_first else sorted(DATE_FORMATS, key=lambda f: not f.startswith("%m"))
    for fmt in formats:
        try:
            return datetime.strptime(v, fmt).date()
        except ValueError:
            continue
    return None


def hours_of(value: str, column: str = "") -> float | None:
    v = value.strip().lower()
    if not v:
        return None
    if re.fullmatch(r"\d+(\.\d+)?", v):
        number = float(v)
        # Jira exports "Original Estimate" in seconds.
        if "original estimate" in column.lower() and number >= 60:
            number = number / 3600
        return round(min(number, 10000), 2)
    total, found = 0.0, False
    for amount, unit in re.findall(r"(\d+(?:\.\d+)?)\s*(w|d|h|m)\w*", v):
        found = True
        total += float(amount) * {"w": 40, "d": 8, "h": 1, "m": 1 / 60}[unit]
    return round(min(total, 10000), 2) if found else None


def labels_of(value: str) -> list[str]:
    return [x.strip() for x in re.split(r"[,;|]", value) if x.strip()][:20]
