"""Attachments on issues and features: PDFs, Office documents, text, archives and pictures.

Files are uploaded as the raw request body (?name= gives the file name). They are checked by their
first bytes, not by what the browser claims, and are only ever downloaded as attachments, never
opened as web pages, so an uploaded file cannot run in the app.
"""
import secrets
import urllib.parse
import zipfile
from io import BytesIO

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Attachment, Feature, Issue, StoredFile, User
from ..security import get_current_user
from ..serializers import dt, user_brief
from .projects import can_manage, get_project, log_activity

router = APIRouter(prefix="/api", tags=["attachments"])

MAX_SIZE = 20 * 1024 * 1024
MAX_PER_ITEM = 50

# Extension → what it is served as. Anything else is refused.
TYPES = {
    "pdf": "application/pdf",
    "doc": "application/msword", "xls": "application/vnd.ms-excel", "ppt": "application/vnd.ms-powerpoint",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "odt": "application/vnd.oasis.opendocument.text", "ods": "application/vnd.oasis.opendocument.spreadsheet",
    "odp": "application/vnd.oasis.opendocument.presentation",
    "txt": "text/plain", "csv": "text/csv", "md": "text/markdown", "log": "text/plain", "json": "application/json",
    "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp",
    "zip": "application/zip",
}
ZIP_BASED = {"docx", "xlsx", "pptx", "odt", "ods", "odp", "zip"}
OLE_BASED = {"doc", "xls", "ppt"}
TEXT_BASED = {"txt", "csv", "md", "log", "json"}


def check_file(name: str, data: bytes) -> str:
    """The content type to store, after making sure the bytes really are that kind of file."""
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in TYPES:
        raise HTTPException(415, "That kind of file cannot be attached. Use PDF, Word, Excel, PowerPoint, text, CSV, ZIP or an image.")
    head = data[:16]
    ok = {
        "pdf": head.startswith(b"%PDF-"),
        "png": head.startswith(b"\x89PNG\r\n\x1a\n"),
        "jpg": head.startswith(b"\xff\xd8\xff"), "jpeg": head.startswith(b"\xff\xd8\xff"),
        "gif": head[:6] in (b"GIF87a", b"GIF89a"),
        "webp": head[:4] == b"RIFF" and data[8:12] == b"WEBP",
    }.get(ext)
    if ext in ZIP_BASED:
        ok = head.startswith(b"PK\x03\x04") and zipfile.is_zipfile(BytesIO(data))
    elif ext in OLE_BASED:
        ok = head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
    elif ext in TEXT_BASED:
        try:
            data[:200_000].decode("utf-8")
            ok = b"\x00" not in data[:200_000]
        except UnicodeDecodeError:
            ok = False
    if not ok:
        raise HTTPException(415, f"This file does not look like a real .{ext} file")
    return TYPES[ext]


def clean_name(name: str) -> str:
    name = name.replace("\\", "/").rsplit("/", 1)[-1].strip().replace("\x00", "")
    name = "".join(ch for ch in name if ch.isprintable())
    return (name or "file")[:255]


def attachment_out(a: Attachment) -> dict:
    return {
        "id": a.id, "filename": a.filename, "content_type": a.content_type, "size": a.size,
        "uploaded_by": user_brief(a.uploaded_by), "created_at": dt(a.created_at),
        "issue_id": a.issue_id, "feature_id": a.feature_id,
    }


def _target(db: Session, kind: str, item_id: int, user: User):
    model, section = (Issue, "issues") if kind == "issues" else (Feature, "features")
    item = db.get(model, item_id)
    if not item or getattr(item, "deleted_at", None) is not None:
        raise HTTPException(404, "Not found")
    project = get_project(db, item.project_id, user, section=section)
    return item, project


def _list(db: Session, kind: str, item_id: int):
    column = Attachment.issue_id if kind == "issues" else Attachment.feature_id
    return db.scalars(select(Attachment).where(column == item_id).order_by(Attachment.created_at.desc())).all()


def _routes(kind: str):
    label = "issue" if kind == "issues" else "feature"

    @router.get(f"/{kind}/{{item_id}}/attachments", name=f"list_{label}_attachments")
    def list_attachments(item_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
        _target(db, kind, item_id, user)
        return [attachment_out(a) for a in _list(db, kind, item_id)]

    @router.post(f"/{kind}/{{item_id}}/attachments", status_code=201, name=f"add_{label}_attachment")
    async def add_attachment(item_id: int, request: Request, name: str = Query(min_length=1, max_length=255),
                             user: User = Depends(get_current_user), db: Session = Depends(get_db)):
        item, project = _target(db, kind, item_id, user)
        declared = request.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > MAX_SIZE:
            raise HTTPException(413, "Files can be at most 20 MB")
        data = await request.body()
        if not data:
            raise HTTPException(422, "The file is empty")
        if len(data) > MAX_SIZE:
            raise HTTPException(413, "Files can be at most 20 MB")
        if len(_list(db, kind, item_id)) >= MAX_PER_ITEM:
            raise HTTPException(409, f"An {label} can have at most {MAX_PER_ITEM} attachments")
        filename = clean_name(name)
        content_type = check_file(filename, data)
        stored = StoredFile(key=secrets.token_urlsafe(24), content_type=content_type[:40], size=len(data), data=data, uploader_id=user.id)
        db.add(stored)
        db.flush()
        attachment = Attachment(
            project_id=project.id, issue_id=item.id if kind == "issues" else None,
            feature_id=item.id if kind == "features" else None, file_id=stored.id, filename=filename,
            content_type=content_type, size=len(data), uploaded_by_id=user.id,
        )
        db.add(attachment)
        what = f"{project.key}-{item.number}" if kind == "issues" else f"feature “{item.title}”"
        log_activity(db, project.id, user, f"attached “{filename}” to {what}", item.id if kind == "issues" else None)
        db.commit()
        return attachment_out(attachment)


_routes("issues")
_routes("features")


def _get(db: Session, attachment_id: int, user: User) -> tuple[Attachment, object]:
    a = db.get(Attachment, attachment_id)
    if not a:
        raise HTTPException(404, "Attachment not found")
    _, project = _target(db, "issues" if a.issue_id else "features", a.issue_id or a.feature_id, user)
    return a, project


@router.get("/attachments/{attachment_id}/download")
def download(attachment_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    a, _ = _get(db, attachment_id, user)
    quoted = urllib.parse.quote(a.filename)
    return Response(content=a.file.data, media_type=a.content_type, headers={
        # Always a download, never a page in the app: nothing uploaded can run here.
        "Content-Disposition": f"attachment; filename*=UTF-8''{quoted}",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
    })


@router.delete("/attachments/{attachment_id}", status_code=204)
def delete_attachment(attachment_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    a, project = _get(db, attachment_id, user)
    if a.uploaded_by_id != user.id and not can_manage(project, user):
        raise HTTPException(403, "Only the person who added it or the project owner can remove it")
    log_activity(db, project.id, user, f"removed the attachment “{a.filename}”", a.issue_id)
    stored = a.file
    db.delete(a)
    db.delete(stored)
    db.commit()


def attachment_counts(db: Session, kind: str, ids: list[int]) -> dict[int, int]:
    column = Attachment.issue_id if kind == "issues" else Attachment.feature_id
    rows = db.execute(select(column, func.count()).where(column.in_(ids or [0])).group_by(column)).all()
    return dict(rows)
