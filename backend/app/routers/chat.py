"""Chat: one-to-one and group conversations with replies, reactions, images, pins and read receipts."""
import re

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import ChatMessage, ChatReaction, Conversation, ConversationMember, ConversationRead, Notification, Project, User, project_members, utcnow
from ..realtime import hub
from ..security import get_current_user
from ..serializers import dt, user_brief

router = APIRouter(prefix="/api/chat", tags=["chat"])

REACTIONS = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🙏", "✅"]


class DirectIn(BaseModel):
    user_id: int


class MessageIn(BaseModel):
    body: str = Field(default="", max_length=4000)
    image_url: str | None = Field(default=None, max_length=200)
    reply_to_id: int | None = None


class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    member_ids: list[int] = Field(min_length=1, max_length=100)


class GroupRename(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class MembersIn(BaseModel):
    user_ids: list[int] = Field(min_length=1, max_length=100)


class MessageEdit(BaseModel):
    body: str = Field(default="", max_length=4000)


class PinIn(BaseModel):
    pinned: bool


class ForwardIn(BaseModel):
    conversation_ids: list[int] = Field(default=[], max_length=20)
    user_ids: list[int] = Field(default=[], max_length=20)


class ChatSettings(BaseModel):
    """One person's own settings for a conversation; nobody else sees them."""

    pinned: bool | None = None
    muted: bool | None = None
    unread: bool | None = None


class ReactionIn(BaseModel):
    emoji: str = Field(max_length=16)


def _snippet(message: ChatMessage | None) -> dict | None:
    if not message:
        return None
    return {
        "id": message.id,
        "sender_name": message.sender.full_name if message.sender else "Deleted user",
        "body": message.body[:140] or ("Photo" if message.image_url else ""),
    }


def message_out(m: ChatMessage, viewer_id: int) -> dict:
    grouped: dict[str, list[int]] = {}
    for reaction in m.reactions:
        grouped.setdefault(reaction.emoji, []).append(reaction.user_id)
    return {
        "id": m.id,
        "conversation_id": m.conversation_id,
        "sender": user_brief(m.sender),
        "body": m.body,
        "image_url": m.image_url,
        "reply_to": _snippet(m.reply_to) if m.reply_to_id else None,
        "mentions": [int(x) for x in (m.mentions or "").split(",") if x],
        "mentions_all": bool(m.mentions_all),
        "reactions": [
            {"emoji": emoji, "count": len(users), "mine": viewer_id in users, "user_ids": users}
            for emoji, users in sorted(
                grouped.items(),
                key=lambda item: REACTIONS.index(item[0]) if item[0] in REACTIONS else 99,
            )
        ],
        "forwarded": bool(m.forwarded),
        "edited_at": dt(m.edited_at),
        "pinned_at": dt(m.pinned_at),
        "created_at": dt(m.created_at),
    }


def _group_member_ids(db: Session, conversation_id: int) -> list[int]:
    return list(db.scalars(select(ConversationMember.user_id).where(ConversationMember.conversation_id == conversation_id)))


def _participants(conv: Conversation, db: Session | None = None) -> list[int]:
    if conv.kind == "group":
        from sqlalchemy.orm import object_session

        return _group_member_ids(db or object_session(conv), conv.id)
    return [u for u in (conv.user_a_id, conv.user_b_id) if u is not None]


def _other_id(conv: Conversation, user: User) -> int | None:
    return conv.user_b_id if conv.user_a_id == user.id else conv.user_a_id


def _others(conv: Conversation, user: User, db: Session) -> list[int]:
    return [u for u in _participants(conv, db) if u != user.id]


def _get_conversation(db: Session, conversation_id: int, user: User) -> Conversation:
    conv = db.get(Conversation, conversation_id)
    # Chat is personal: only the people in a conversation can reach it.
    if conv and conv.kind == "direct" and user.id in (conv.user_a_id, conv.user_b_id):
        return conv
    if conv and conv.kind == "group" and db.get(ConversationMember, (conv.id, user.id)):
        return conv
    raise HTTPException(404, "Conversation not found")


def _my_conversations(db: Session, user: User) -> list[Conversation]:
    groups = select(ConversationMember.conversation_id).where(ConversationMember.user_id == user.id)
    return list(
        db.scalars(
            select(Conversation).where(
                or_(
                    (Conversation.kind == "direct")
                    & or_(Conversation.user_a_id == user.id, Conversation.user_b_id == user.id),
                    (Conversation.kind == "group") & Conversation.id.in_(groups),
                )
            )
        ).all()
    )


def _read_marker(db: Session, conversation_id: int, user_id: int) -> ConversationRead:
    marker = db.get(ConversationRead, (conversation_id, user_id))
    if not marker:
        try:
            with db.begin_nested():
                marker = ConversationRead(conversation_id=conversation_id, user_id=user_id, last_read_id=0)
                db.add(marker)
        except IntegrityError:  # created by a simultaneous request
            marker = db.get(ConversationRead, (conversation_id, user_id))
    return marker


def _last_read(db: Session, conversation_id: int, user_id: int | None) -> int:
    if user_id is None:
        return 0
    marker = db.get(ConversationRead, (conversation_id, user_id))
    return marker.last_read_id if marker else 0


def _unread(db: Session, user: User, conversation_id: int) -> int:
    return db.scalar(
        select(func.count())
        .select_from(ChatMessage)
        .where(
            ChatMessage.conversation_id == conversation_id,
            ChatMessage.id > _last_read(db, conversation_id, user.id),
            or_(ChatMessage.sender_id != user.id, ChatMessage.sender_id.is_(None)),
        )
    )


def _unread_mentions(db: Session, user: User, conversation_id: int, by_name: bool = False) -> int:
    """Unread messages that @mention this person (or @all, unless only mentions by name count)."""
    rows = db.execute(
        select(ChatMessage.mentions, ChatMessage.mentions_all).where(
            ChatMessage.conversation_id == conversation_id, ChatMessage.id > _last_read(db, conversation_id, user.id),
            ChatMessage.sender_id != user.id, or_(ChatMessage.mentions_all.is_(True), ChatMessage.mentions != ""),
        )
    ).all()
    mine = str(user.id)
    return sum(1 for mentions, everyone in rows if (everyone and not by_name) or mine in (mentions or "").split(","))


def conversation_out(db: Session, conv: Conversation, user: User) -> dict:
    mine = db.get(ConversationRead, (conv.id, user.id))
    last = db.scalar(
        select(ChatMessage)
        .where(ChatMessage.conversation_id == conv.id)
        .order_by(ChatMessage.id.desc())
        .limit(1)
    )
    if conv.kind == "group":
        members = db.scalars(
            select(User).join(ConversationMember, ConversationMember.user_id == User.id)
            .where(ConversationMember.conversation_id == conv.id).order_by(User.full_name)
        ).all()
        identity = {
            "kind": "group",
            "title": conv.name or "Group",
            "members": [user_brief(m) for m in members],
            "created_by_id": conv.created_by_id,
            "active": True,
            "user": None,
            "other_last_read_id": 0,
        }
    else:
        other = conv.user_b if conv.user_a_id == user.id else conv.user_a
        identity = {
            "kind": "direct",
            "title": other.full_name if other else "Deleted user",
            "user": user_brief(other),
            "active": bool(other and other.is_active),
            "other_last_read_id": _last_read(db, conv.id, other.id if other else None),
        }
    return {
        "id": conv.id,
        **identity,
        "unread": _unread(db, user, conv.id),
        "pinned": bool(mine and mine.pinned),
        "muted": bool(mine and mine.muted),
        "marked_unread": bool(mine and mine.marked_unread),
        "mentions": _unread_mentions(db, user, conv.id),
        "last_message": (
            {
                # “/me is reviewing” reads as “Sam is reviewing”.
                "body": (f"{last.sender.full_name.split(' ')[0] if last.sender else 'Someone'} {last.body[4:]}"
                         if last.body.startswith("/me ") else last.body)[:120] or ("📷 Photo" if last.image_url else ""),
                "sender_name": "You"
                if last.sender_id == user.id
                else (last.sender.full_name.split(" ")[0] if last.sender else "Someone"),
                "action": last.body.startswith("/me "),  # already names the sender
                "created_at": dt(last.created_at),
            }
            if last
            else None
        ),
        "sort_at": dt(conv.last_message_at or conv.created_at),
    }


@router.get("/conversations")
def list_conversations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = [conversation_out(db, c, user) for c in _my_conversations(db, user)]
    with_messages = sorted([r for r in rows if r["last_message"]], key=lambda r: (r["pinned"], r["sort_at"]), reverse=True)
    empty = sorted([r for r in rows if not r["last_message"]], key=lambda r: r["title"].lower())
    return with_messages + empty


@router.get("/unread")
def unread_total(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """For the badge in the menu. A muted conversation counts only when it mentions this person."""
    count = 0
    for conv in _my_conversations(db, user):
        mine = db.get(ConversationRead, (conv.id, user.id))
        if mine and mine.muted:
            count += _unread_mentions(db, user, conv.id, by_name=True)
        else:
            count += _unread(db, user, conv.id) or int(bool(mine and mine.marked_unread))
    return {"count": count}


@router.get("/online")
def online_users(user: User = Depends(get_current_user)):
    return {"online": hub.online(user.org_id)}


@router.post("/direct")
def open_direct(data: DirectIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Find or start the direct conversation with another user."""
    return conversation_out(db, _direct(db, user, data.user_id), user)


def _direct(db: Session, user: User, user_id: int) -> Conversation:
    other = db.get(User, user_id)
    if not other or not other.is_active:
        raise HTTPException(404, "User not found")
    if other.id == user.id:
        raise HTTPException(400, "You cannot start a conversation with yourself")
    a, b = sorted((user.id, other.id))
    conv = db.scalar(
        select(Conversation).where(Conversation.user_a_id == a, Conversation.user_b_id == b)
    )
    if not conv:
        try:
            conv = Conversation(kind="direct", user_a_id=a, user_b_id=b)
            db.add(conv)
            db.commit()
        except IntegrityError:  # the other person opened it at the same moment
            db.rollback()
            conv = db.scalar(
                select(Conversation).where(Conversation.user_a_id == a, Conversation.user_b_id == b)
            )
    return conv


@router.get("/conversations/{conversation_id}/messages")
def list_messages(
    conversation_id: int,
    after: int | None = Query(default=None, ge=0),
    before: int | None = Query(default=None, ge=1),
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Newest page by default; `after` returns only newer messages, `before` older ones."""
    conv = _get_conversation(db, conversation_id, user)
    stmt = select(ChatMessage).where(ChatMessage.conversation_id == conv.id)
    if after is not None:
        rows = db.scalars(stmt.where(ChatMessage.id > after).order_by(ChatMessage.id).limit(limit)).all()
        has_more = False
    else:
        if before is not None:
            stmt = stmt.where(ChatMessage.id < before)
        rows = db.scalars(stmt.order_by(ChatMessage.id.desc()).limit(limit + 1)).all()
        has_more = len(rows) > limit
        rows = list(reversed(rows[:limit]))
    if after is None and before is None and _read_marker(db, conv.id, user.id).marked_unread:
        _read_marker(db, conv.id, user.id).marked_unread = False
        db.commit()
    if rows and before is None:
        marker = _read_marker(db, conv.id, user.id)
        if rows[-1].id > marker.last_read_id:
            marker.last_read_id = rows[-1].id
            db.commit()
            # Read receipt for everyone else in the conversation.
            hub.push(
                _others(conv, user, db),
                {"type": "chat.read", "conversation_id": conv.id, "last_read_id": marker.last_read_id, "user_id": user.id},
            )
    return {
        "messages": [message_out(m, user.id) for m in rows],
        "has_more": has_more,
        "other_last_read_id": _last_read(db, conv.id, _other_id(conv, user)) if conv.kind == "direct" else 0,
        # Group chats: how far each other member has read, for "Seen by" receipts.
        "reads": {
            str(uid): _last_read(db, conv.id, uid) for uid in _others(conv, user, db)
        } if conv.kind == "group" else {},
    }


@router.post("/conversations/{conversation_id}/messages", status_code=201)
def send_message(
    conversation_id: int,
    data: MessageIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = _get_conversation(db, conversation_id, user)
    body = data.body.strip()
    if data.image_url is not None and not data.image_url.startswith("/api/files/"):
        raise HTTPException(422, "Upload the image first")
    if not body and not data.image_url:
        raise HTTPException(422, "Message is empty")
    _check_can_receive(conv, user)
    reply_to_id = None
    if data.reply_to_id is not None:
        target = db.get(ChatMessage, data.reply_to_id)
        if not target or target.conversation_id != conv.id:
            raise HTTPException(422, "You can only reply to a message in this conversation")
        reply_to_id = target.id
    message = ChatMessage(
        conversation_id=conv.id,
        sender_id=user.id,
        body=body,
        image_url=data.image_url,
        reply_to_id=reply_to_id,
    )
    _add_message(db, conv, message, user)
    _notify_mentions(db, conv, message, user)
    db.commit()
    db.refresh(message)
    _push(db, conv, message, "chat.message")
    return message_out(message, user.id)


def _check_can_receive(conv: Conversation, user: User) -> None:
    if conv.kind == "direct":
        other = conv.user_b if conv.user_a_id == user.id else conv.user_a
        if not other or not other.is_active:
            raise HTTPException(400, "This person can no longer receive messages")


def _add_message(db: Session, conv: Conversation, message: ChatMessage, user: User) -> None:
    db.add(message)
    conv.last_message_at = utcnow()
    db.flush()
    _read_marker(db, conv.id, user.id).last_read_id = message.id


def _push(db: Session, conv: Conversation, message: ChatMessage, kind: str) -> None:
    """Deliver instantly to everyone's open tabs (the sender may have several)."""
    for participant in _participants(conv, db):
        hub.push([participant], {"type": kind, "message": message_out(message, participant)})


# “@dana” mentions a member by username; in a group, “@all” (or @everyone) mentions every member.
MENTION = re.compile(r"(?<![\w@.])@([A-Za-z0-9._-]{2,50})")
EVERYONE = {"all", "everyone", "here"}


def _notify_mentions(db: Session, conv: Conversation, message: ChatMessage, sender: User, told: set[int] = frozenset()) -> None:
    """Note who is mentioned and tell them, except those `told` before the message was edited."""
    message.mentions, message.mentions_all = "", False
    names = {m.group(1).lower().rstrip("._-") for m in MENTION.finditer(message.body or "")}
    if not names:
        return
    ids = _participants(conv, db)
    members = {u.username.lower(): u for u in db.scalars(select(User).where(User.id.in_(ids or [0]), User.is_active)).all()}
    everyone = conv.kind == "group" and bool(names & EVERYONE)
    named = {members[n].id for n in names if n in members and members[n].id != sender.id}
    message.mentions = ",".join(str(i) for i in sorted(named))
    message.mentions_all = everyone
    recipients = set(named)
    if everyone:
        muted = set(db.scalars(select(ConversationRead.user_id).where(ConversationRead.conversation_id == conv.id, ConversationRead.muted)))
        recipients |= {u.id for u in members.values() if u.id != sender.id and u.id not in muted}
    recipients -= told
    where = f"in {conv.name}" if conv.kind == "group" and conv.name else "in a message"
    snippet = (message.body or "").strip().replace("\n", " ")
    snippet = snippet if len(snippet) <= 120 else snippet[:117] + "…"
    for uid in recipients:
        who = "you" if uid in named or not everyone else "everyone"
        db.add(Notification(user_id=uid, conversation_id=conv.id,
                            message=f"{sender.full_name} mentioned {who} {where}: “{snippet}”"[:500]))
        db.info.setdefault("notify_users", set()).add(uid)


def _get_message(db: Session, message_id: int, user: User) -> tuple[ChatMessage, Conversation]:
    message = db.get(ChatMessage, message_id)
    if not message:
        raise HTTPException(404, "Message not found")
    return message, _get_conversation(db, message.conversation_id, user)


@router.post("/messages/{message_id}/reactions")
def toggle_reaction(
    message_id: int,
    data: ReactionIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Add the reaction, or remove it if this user already gave it."""
    if data.emoji not in REACTIONS:
        raise HTTPException(422, "That reaction is not available")
    message, conv = _get_message(db, message_id, user)
    existing = db.get(ChatReaction, (message.id, user.id, data.emoji))
    if existing:
        db.delete(existing)
    else:
        db.add(ChatReaction(message_id=message.id, user_id=user.id, emoji=data.emoji))
    db.commit()
    db.refresh(message)
    _push(db, conv, message, "chat.updated")
    return message_out(message, user.id)


@router.patch("/messages/{message_id}")
def edit_message(message_id: int, data: MessageEdit, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Correct your own message. People added to it with @ are told; those already told are not told again."""
    message, conv = _get_message(db, message_id, user)
    if message.sender_id != user.id:
        raise HTTPException(404, "Message not found")
    body = data.body.strip()
    if not body and not message.image_url:
        raise HTTPException(422, "Message is empty")
    if body != message.body:
        told = set(_participants(conv, db)) if message.mentions_all else {int(x) for x in (message.mentions or "").split(",") if x}
        message.body = body
        message.edited_at = utcnow()
        _notify_mentions(db, conv, message, user, told)
        db.commit()
        db.refresh(message)
        _push(db, conv, message, "chat.updated")
    return message_out(message, user.id)


@router.post("/messages/{message_id}/pin")
def pin_message(message_id: int, data: PinIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Pin a message for everyone in the conversation, or unpin it."""
    message, conv = _get_message(db, message_id, user)
    if message.sender_id is None:
        raise HTTPException(404, "Message not found")
    message.pinned_at = utcnow() if data.pinned else None
    message.pinned_by_id = user.id if data.pinned else None
    db.commit()
    db.refresh(message)
    _push(db, conv, message, "chat.updated")
    return message_out(message, user.id)


@router.post("/messages/{message_id}/forward")
def forward_message(message_id: int, data: ForwardIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Send a copy to other conversations or people. Mentions in the copy notify nobody."""
    message, _ = _get_message(db, message_id, user)
    if message.sender_id is None:
        raise HTTPException(404, "Message not found")
    targets = {c.id: c for c in (_get_conversation(db, i, user) for i in data.conversation_ids)}
    for user_id in data.user_ids:
        direct = _direct(db, user, user_id)
        targets[direct.id] = direct
    if not targets:
        raise HTTPException(422, "Choose who to forward it to")
    for conv in targets.values():
        _check_can_receive(conv, user)
    body = message.body
    if body.startswith("/me "):  # names whoever sent it first, not the person forwarding it
        body = f"{message.sender.full_name.split(' ')[0]} {body[4:]}"
    copies = []
    for conv in targets.values():
        copy = ChatMessage(conversation_id=conv.id, sender_id=user.id, body=body, image_url=message.image_url, forwarded=True)
        _add_message(db, conv, copy, user)
        copies.append((conv, copy))
    db.commit()
    for conv, copy in copies:
        db.refresh(copy)
        _push(db, conv, copy, "chat.message")
    return {"sent": len(copies)}


@router.get("/conversations/{conversation_id}/pinned")
def pinned_messages(conversation_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conv = _get_conversation(db, conversation_id, user)
    rows = db.scalars(
        select(ChatMessage).where(ChatMessage.conversation_id == conv.id, ChatMessage.pinned_at.is_not(None))
        .order_by(ChatMessage.pinned_at.desc()).limit(100)
    ).all()
    return [message_out(m, user.id) for m in rows]


@router.get("/conversations/{conversation_id}/search")
def search_messages(conversation_id: int, q: str = Query(min_length=1, max_length=100), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Messages in this conversation containing the text, newest first."""
    conv = _get_conversation(db, conversation_id, user)
    term = q.strip()
    if not term:
        return []
    rows = db.scalars(
        select(ChatMessage).where(
            ChatMessage.conversation_id == conv.id, ChatMessage.sender_id.is_not(None),
            ChatMessage.body.icontains(term, autoescape=True),
        ).order_by(ChatMessage.id.desc()).limit(50)
    ).all()
    return [message_out(m, user.id) for m in rows]


@router.patch("/conversations/{conversation_id}/settings")
def conversation_settings(conversation_id: int, data: ChatSettings, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conv = _get_conversation(db, conversation_id, user)
    mine = _read_marker(db, conv.id, user.id)
    if data.pinned is not None:
        mine.pinned = data.pinned
    if data.muted is not None:
        mine.muted = data.muted
    if data.unread is not None:
        mine.marked_unread = data.unread
        if not data.unread:
            mine.last_read_id = db.scalar(select(func.max(ChatMessage.id)).where(ChatMessage.conversation_id == conv.id)) or 0
    db.commit()
    return conversation_out(db, conv, user)


@router.get("/people/{user_id}")
def person_card(user_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """The card shown when pointing at someone: only what the person looking may already see."""
    from .projects import visible_projects_query

    person = db.get(User, user_id)
    if not person:
        raise HTTPException(404, "User not found")
    theirs = or_(
        Project.owner_id == person.id,
        Project.id.in_(select(project_members.c.project_id).where(project_members.c.user_id == person.id)),
    )
    shared = db.scalars(visible_projects_query(user).where(theirs, Project.status != "archived").order_by(Project.name)).all()
    return {
        **user_brief(person),
        "role": person.role,
        "active": person.is_active,
        "email": person.email if user.role == "admin" or user.id == person.id else None,
        "joined_at": dt(person.created_at),
        "projects": [{"id": p.id, "name": p.name, "color": p.color} for p in shared],
    }


@router.delete("/messages/{message_id}", status_code=204)
def delete_message(
    message_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    message, conv = _get_message(db, message_id, user)
    if message.sender_id != user.id:
        raise HTTPException(404, "Message not found")
    payload = {"type": "chat.deleted", "conversation_id": conv.id, "message_id": message.id}
    db.delete(message)
    db.commit()
    hub.push(_participants(conv, db), payload)



# ───────────── Group chats ─────────────


def _active_users(db: Session, ids: list[int]) -> list[User]:
    users = db.scalars(select(User).where(User.id.in_(ids or [0]), User.is_active)).all()
    if len(users) != len(set(ids)):
        raise HTTPException(422, "Every member must be an active user")
    return list(users)


def _system_message(db: Session, conv: Conversation, user: User, text: str) -> None:
    message = ChatMessage(conversation_id=conv.id, sender_id=None, body=f"{user.full_name} {text}")
    db.add(message)
    conv.last_message_at = utcnow()
    db.flush()
    # The person who did it has, by definition, seen it.
    _read_marker(db, conv.id, user.id).last_read_id = message.id


def _get_group(db: Session, conversation_id: int, user: User) -> Conversation:
    conv = _get_conversation(db, conversation_id, user)
    if conv.kind != "group":
        raise HTTPException(400, "This is not a group conversation")
    return conv


def _broadcast_group(db: Session, conv: Conversation, extra_users=()):
    for uid in set(_participants(conv, db)) | set(extra_users):
        hub.push([uid], {"type": "chat.group", "conversation_id": conv.id})


@router.post("/groups", status_code=201)
def create_group(data: GroupIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    from ..saas import require_feature

    require_feature(db, user, "group_chat")
    members = _active_users(db, [i for i in data.member_ids if i != user.id])
    if not members:
        raise HTTPException(422, "Add at least one other person")
    conv = Conversation(kind="group", name=data.name.strip(), created_by_id=user.id)
    db.add(conv)
    db.flush()
    for uid in {user.id, *(m.id for m in members)}:
        db.add(ConversationMember(conversation_id=conv.id, user_id=uid))
    _system_message(db, conv, user, f"created the group “{conv.name}”")
    db.commit()
    _broadcast_group(db, conv)
    return conversation_out(db, conv, user)


@router.patch("/groups/{conversation_id}")
def rename_group(conversation_id: int, data: GroupRename, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conv = _get_group(db, conversation_id, user)
    conv.name = data.name.strip()
    _system_message(db, conv, user, f"renamed the group to “{conv.name}”")
    db.commit()
    _broadcast_group(db, conv)
    return conversation_out(db, conv, user)


@router.post("/groups/{conversation_id}/members")
def add_group_members(conversation_id: int, data: MembersIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conv = _get_group(db, conversation_id, user)
    current = set(_group_member_ids(db, conv.id))
    added = [u for u in _active_users(db, data.user_ids) if u.id not in current]
    for member in added:
        db.add(ConversationMember(conversation_id=conv.id, user_id=member.id))
    if added:
        _system_message(db, conv, user, "added " + ", ".join(m.full_name for m in added))
    db.commit()
    _broadcast_group(db, conv)
    return conversation_out(db, conv, user)


@router.delete("/groups/{conversation_id}/members/{user_id}")
def remove_group_member(conversation_id: int, user_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Leave the group (your own id), or — for the group's creator — remove someone."""
    conv = _get_group(db, conversation_id, user)
    if user_id != user.id and conv.created_by_id != user.id and user.role != "admin":
        raise HTTPException(403, "Only the person who created the group can remove members")
    membership = db.get(ConversationMember, (conv.id, user_id))
    if not membership:
        raise HTTPException(404, "That person is not in this group")
    removed = db.get(User, user_id)
    db.delete(membership)
    _system_message(db, conv, user, "left the group" if user_id == user.id else f"removed {removed.full_name if removed else 'a member'}")
    db.commit()
    _broadcast_group(db, conv, extra_users=[user_id])
    if user_id == user.id:
        return {"left": True}
    return conversation_out(db, conv, user)
