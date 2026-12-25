"""Importing work from Excel, CSV, Jira and Trello.

Step 1 (preview) reads the file, keeps it for a day, and suggests how its columns, statuses and
people map to Trackly. Step 2 (import) creates the issues, plus features from epics and milestones
from sprints or versions, in one transaction: either everything is imported or nothing is.
"""
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import importer, signoff
from ..access import access
from ..database import get_db
from ..models import ChecklistItem, Feature, Issue, Milestone, StoredFile, User, project_members, utcnow
from ..security import get_current_user
from ..workflow import default_status, project_statuses, DEFAULT_STATUSES
from .issues import _clean_labels
from .projects import get_project, log_activity

router = APIRouter(prefix="/api", tags=["import"])

UPLOAD_TYPE = "application/x-trackly-import"
SOURCE_NAMES = {"jira": "Jira", "trello": "Trello", "excel": "Excel", "csv": "a CSV file"}


def _people(db: Session):
    return db.scalars(select(User).where(User.is_active).order_by(User.full_name)).all()


def _guess_person(value: str, people) -> int | None:
    v = value.split(",")[0].strip().lower()
    if not v:
        return None
    for u in people:
        if v in (u.email.lower(), u.username.lower(), u.full_name.lower()):
            return u.id
    first = [u for u in people if u.full_name.lower().split()[0] == v.split()[0]] if v.split() else []
    return first[0].id if len(first) == 1 else None


@router.post("/import/preview")
async def preview(request: Request, name: str = Query(min_length=1, max_length=255), project_id: int | None = None,
                  user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Read the file and suggest a mapping. Nothing is created yet."""
    data = await request.body()
    if not data:
        raise HTTPException(422, "The file is empty")
    try:
        table = importer.read_file(name, data)
    except importer.ImportError_ as err:
        raise HTTPException(422, str(err))
    # Uploads older than a day are no longer needed.
    db.execute(delete(StoredFile).where(StoredFile.content_type == UPLOAD_TYPE, StoredFile.created_at < utcnow() - timedelta(days=1)))
    ext = name.rsplit(".", 1)[-1].lower()[:8] if "." in name else "csv"
    stored = StoredFile(key=f"{secrets.token_urlsafe(18)}.{ext}", content_type=UPLOAD_TYPE, size=len(data), data=data, uploader_id=user.id)
    db.add(stored)

    project = get_project(db, project_id, user, section="issues", write=False) if project_id else None
    statuses = project_statuses(project) if project else DEFAULT_STATUSES
    keys = [s["key"] for s in statuses]
    people = _people(db)
    values: dict[str, list[str]] = {}
    for column in table["columns"]:
        distinct = []
        for row in table["rows"]:
            for part in ([row[column]] if column not in ("Members",) else row[column].split(",")):
                part = part.strip()[:80]
                if part and part not in distinct:
                    distinct.append(part)
            if len(distinct) > 100:
                break
        if len(distinct) <= 100:
            values[column] = distinct
    every = {v for vs in values.values() for v in vs}
    db.commit()
    return {
        "upload": stored.key, "filename": name, "source": table["source"], "board": table.get("board", ""),
        "total": len(table["rows"]), "columns": table["columns"], "sample": table["rows"][:8],
        "fields": importer.FIELDS, "mapping": importer.suggest_mapping(table["columns"]), "values": values,
        "statuses": [{"key": s["key"], "label": s["label"]} for s in statuses],
        "status_guess": {v: importer.suggest_status(v, keys) for v in every},
        "people": [{"id": u.id, "full_name": u.full_name, "username": u.username} for u in people],
        "people_guess": {v: _guess_person(v, people) for v in every},
        "has_checklists": any(e.get("checklist") for e in table["extra"]),
    }


class ImportIn(BaseModel):
    upload: str = Field(min_length=10, max_length=80)
    mapping: dict[str, str | None]
    statuses: dict[str, str] = {}  # value in the file → Trackly status key
    people: dict[str, int | None] = {}  # value in the file → user id (None = unassigned)
    day_first: bool = True  # 03/04/2026 is 3 April (India, UK) rather than March 4 (US)
    epics_as_features: bool = True
    add_members: bool = True


@router.post("/projects/{project_id}/import")
def run_import(project_id: int, data: ImportIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_project(db, project_id, user, section="issues", write=True)
    stored = db.scalar(select(StoredFile).where(StoredFile.key == data.upload, StoredFile.content_type == UPLOAD_TYPE))
    if not stored or stored.uploader_id != user.id:
        raise HTTPException(404, "The uploaded file has expired. Choose the file again.")
    try:
        table = importer.read_file(stored.key, stored.data)
    except importer.ImportError_ as err:
        raise HTTPException(422, str(err))
    mapping = {f: c for f, c in data.mapping.items() if f in importer.FIELDS and c in table["columns"]}
    if not mapping.get("title"):
        raise HTTPException(422, "Choose which column holds the title")
    acc = access(db, project, user)
    can_features = "features" in acc["sections"] and acc["can_edit"]
    can_milestones = "milestones" in acc["sections"] and acc["can_edit"]
    keys = [s["key"] for s in project_statuses(project)]
    people = {u.id: u for u in _people(db)}
    members = {m.id for m in project.members} | {project.owner_id}
    get = lambda row, field: row.get(mapping[field], "") if mapping.get(field) else ""  # noqa: E731

    result = {"issues": 0, "features": 0, "milestones": 0, "members_added": [], "skipped": [], "unassigned": []}
    features_by_name = {f.title.strip().lower(): f for f in project.features if f.deleted_at is None}
    milestones_by_name = {m.name.strip().lower(): m for m in project.milestones if m.deleted_at is None}
    gated = signoff.gated(db, project)

    def feature_named(name: str, description: str = "", target=None):
        name = name.strip()[:200]
        found = features_by_name.get(name.lower())
        if found or not name or not can_features:
            return found
        f = Feature(project_id=project.id, title=name, description=description, stage="proposed" if gated else "planned", target_date=target)
        db.add(f)
        db.flush()
        features_by_name[name.lower()] = f
        result["features"] += 1
        return f

    def milestone_named(name: str):
        name = name.split(",")[-1].strip()[:120]  # Jira lists every sprint; the last is the current one
        found = milestones_by_name.get(name.lower())
        if found or not name or not can_milestones:
            return found
        m = Milestone(project_id=project.id, name=name)
        db.add(m)
        db.flush()
        milestones_by_name[name.lower()] = m
        result["milestones"] += 1
        return m

    def person_for(value: str):
        if not value.strip():
            return None
        for part in [p.strip() for p in value.split(",")] or [value]:
            uid = data.people.get(part[:80], data.people.get(value[:80]))
            if uid and uid in people:
                if uid not in members:
                    if not (data.add_members and acc["can_manage"]):
                        continue
                    db.execute(project_members.insert().values(project_id=project.id, user_id=uid, role="contributor"))
                    members.add(uid)
                    result["members_added"].append(people[uid].full_name)
                return uid
        if value.strip() not in result["unassigned"]:
            result["unassigned"].append(value.strip()[:80])
        return None

    # Epics become features first, so the tasks under them can be linked.
    epic_rows = set()
    epic_lookup: dict[str, Feature] = {}
    if data.epics_as_features and mapping.get("type") and can_features:
        id_column = next((c for c in table["columns"] if c.lower() == "issue id"), None)
        for i, row in enumerate(table["rows"]):
            if importer.type_of(get(row, "type")) == "epic" and get(row, "title").strip():
                f = feature_named(get(row, "title"), get(row, "description"), importer.date_of(get(row, "due_date"), data.day_first))
                epic_rows.add(i)
                if f:
                    for ref in (get(row, "key"), row.get(id_column, "") if id_column else "", get(row, "title")):
                        if ref.strip():
                            epic_lookup[ref.strip().lower()] = f

    source = SOURCE_NAMES.get(table["source"], "a file")
    project.issue_counter = project.issue_counter or 0
    positions: dict[str, float] = {}
    for i, row in enumerate(table["rows"]):
        if i in epic_rows:
            continue
        title = get(row, "title").strip()
        if not title:
            result["skipped"].append({"row": i + 2, "reason": "no title"})
            continue
        raw_status = get(row, "status").strip()
        status = data.statuses.get(raw_status[:80]) or importer.suggest_status(raw_status, keys) if raw_status else default_status(project)
        if status not in keys:
            status = default_status(project)
        start = importer.date_of(get(row, "start_date"), data.day_first)
        due = importer.date_of(get(row, "due_date"), data.day_first)
        if start and due and due < start:
            start = None
        feature = None
        ref = get(row, "feature").strip()
        if ref:
            feature = epic_lookup.get(ref.lower()) or feature_named(ref)
        milestone = milestone_named(get(row, "milestone")) if get(row, "milestone").strip() else None
        description = get(row, "description")
        key = get(row, "key").strip()
        if key:
            description = (description + "\n\n" if description else "") + f"_Imported from {source}: {key}_"
        if positions.get(status) is None:
            positions[status] = db.scalar(select(func.max(Issue.position)).where(Issue.project_id == project.id, Issue.status == status)) or 0
        positions[status] += 1000
        project.issue_counter += 1
        issue = Issue(
            project_id=project.id, number=project.issue_counter, title=title[:200], description=description[:20000],
            type=importer.type_of(get(row, "type")) if mapping.get("type") else "task",
            status=status, priority=importer.priority_of(get(row, "priority")) if mapping.get("priority") else "medium",
            assignee_id=person_for(get(row, "assignee")), reporter_id=user.id,
            milestone_id=milestone.id if milestone else (feature.milestone_id if feature else None),
            feature_id=feature.id if feature else None, start_date=start, due_date=due,
            estimate_hours=importer.hours_of(get(row, "estimate_hours"), mapping.get("estimate_hours") or ""),
            labels=_clean_labels(importer.labels_of(get(row, "labels"))), position=positions[status],
            completed_at=utcnow() if status == "done" else None,
        )
        if issue.type == "epic":
            issue.type = "story"  # epics that were not made features stay as stories
        db.add(issue)
        db.flush()
        for text in table["extra"][i].get("checklist", []):
            db.add(ChecklistItem(issue_id=issue.id, text=text[:300]))
        result["issues"] += 1
    if result["issues"] == 0 and result["features"] == 0:
        raise HTTPException(422, "Nothing to import: no row has a title.")
    summary = f"imported {result['issues']} issues from {source}"
    if result["features"]:
        summary += f", {result['features']} features"
    if result["milestones"]:
        summary += f" and {result['milestones']} milestones"
    log_activity(db, project.id, user, summary)
    db.delete(stored)
    db.commit()
    return result
