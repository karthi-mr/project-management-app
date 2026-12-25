"""Chat options: edit, pin, forward and search messages; mute, pin and mark conversations; the profile card."""
import pytest
from conftest import ok
from test_chat_mentions import group, mentions_for, say


@pytest.fixture
def team(workspace):
    ws = workspace()
    dana, sam = ws.add_person(full_name="Dana Lee"), ws.add_person(full_name="Sam Carter")
    return ws, dana, sam, group(ws, dana, sam)


def listed(person, conv):
    return next(c for c in ok(person.api.get("/api/chat/conversations")) if c["id"] == conv["id"])


def unread(person):
    return ok(person.api.get("/api/chat/unread"))["count"]


def read(person, conv):
    return ok(person.api.get(f"/api/chat/conversations/{conv['id']}/messages"))["messages"]


def settings(person, conv, **changes):
    return ok(person.api.patch(f"/api/chat/conversations/{conv['id']}/settings", changes))


def test_editing_your_own_message_tells_only_newly_mentioned_people(team):
    _, dana, sam, conv = team
    message = say(dana, conv, f"@{sam.username} ready?")
    edited = ok(dana.api.patch(f"/api/chat/messages/{message['id']}", {"body": f"@{sam.username} ready now?"}))
    assert edited["body"].endswith("ready now?") and edited["edited_at"] and edited["mentions"] == [sam.id]
    assert len(mentions_for(sam)) == 1
    ok(dana.api.patch(f"/api/chat/messages/{message['id']}", {"body": "@all ready now?"}))
    assert len(mentions_for(sam)) == 1 and len(mentions_for(team[0].admin)) == 1
    assert ok(dana.api.patch(f"/api/chat/messages/{message['id']}", {"body": "never mind"}))["mentions_all"] is False
    assert sam.api.patch(f"/api/chat/messages/{message['id']}", {"body": "hacked"}).status_code == 404
    assert dana.api.patch(f"/api/chat/messages/{message['id']}", {"body": "  "}).status_code == 422


def test_pinned_messages_are_shared_and_can_be_unpinned_by_any_member(team):
    _, dana, sam, conv = team
    message = say(dana, conv, "Release is on Friday")
    ok(sam.api.post(f"/api/chat/messages/{message['id']}/pin", {"pinned": True}))
    pinned = lambda who: [m["id"] for m in ok(who.api.get(f"/api/chat/conversations/{conv['id']}/pinned"))]
    assert pinned(dana) == [message["id"]]
    ok(dana.api.post(f"/api/chat/messages/{message['id']}/pin", {"pinned": False}))
    assert pinned(sam) == []


def test_forwarding_copies_the_message_without_notifying_mentions(team):
    ws, dana, sam, conv = team
    message = say(dana, conv, f"/me is meeting @{sam.username}")
    before = len(mentions_for(sam))
    assert ok(ws.admin.api.post(f"/api/chat/messages/{message['id']}/forward", {"user_ids": [sam.id]}))["sent"] == 1
    direct = ok(ws.admin.api.post("/api/chat/direct", {"user_id": sam.id}))
    copy = read(sam, direct)[-1]
    assert copy["forwarded"] and copy["body"].startswith("Dana is meeting") and copy["sender"]["id"] == ws.admin.id
    assert len(mentions_for(sam)) == before
    assert dana.api.post(f"/api/chat/messages/{message['id']}/forward", {}).status_code == 422
    # Neither from a chat you are not in, nor into one.
    assert dana.api.post(f"/api/chat/messages/{copy['id']}/forward", {"conversation_ids": [conv["id"]]}).status_code == 404
    assert dana.api.post(f"/api/chat/messages/{message['id']}/forward", {"conversation_ids": [direct["id"]]}).status_code == 404


def test_searching_one_conversation(team):
    _, dana, sam, conv = team
    say(dana, conv, "The Invoice is 100% ready")
    say(dana, conv, "Lunch?")
    find = lambda q: [m["body"] for m in ok(sam.api.get(f"/api/chat/conversations/{conv['id']}/search", params={"q": q}))]
    assert find("invoice") == ["The Invoice is 100% ready"] == find("100%")
    assert find("%") == ["The Invoice is 100% ready"]  # not a wildcard
    assert find("created the group") == []


def test_muting_hides_counts_and_at_all_but_not_your_name(team):
    _, dana, sam, conv = team
    read(sam, conv)
    settings(sam, conv, muted=True)
    say(dana, conv, "@all hello")
    assert unread(sam) == 0 and mentions_for(sam) == [] and listed(sam, conv)["muted"]
    say(dana, conv, f"@{sam.username} are you there?")
    assert unread(sam) == 1 and len(mentions_for(sam)) == 1
    assert not listed(dana, conv)["muted"]  # only for the person who muted it


def test_pinning_and_marking_a_conversation_as_unread(team):
    ws, dana, sam, conv = team
    direct = ok(sam.api.post("/api/chat/direct", {"user_id": dana.id}))
    say(dana, direct, "Hi Sam")
    read(sam, conv), read(sam, direct)
    settings(sam, conv, pinned=True)
    assert [c["id"] for c in ok(sam.api.get("/api/chat/conversations"))][:2] == [conv["id"], direct["id"]]
    assert unread(sam) == 0
    settings(sam, direct, unread=True)
    assert unread(sam) == 1 and listed(sam, direct)["marked_unread"]
    read(sam, direct)
    assert unread(sam) == 0
    say(dana, direct, "One more")
    settings(sam, direct, unread=False)
    assert unread(sam) == 0


def test_the_profile_card_shows_only_what_the_viewer_may_see(team, workspace):
    ws, dana, sam, _ = team
    shared, private = ws.project("SHR"), ws.project("PRV")
    for project, people in ((shared, (dana, sam)), (private, (dana,))):
        for person in people:
            ok(ws.admin.api.post(f"/api/projects/{project['id']}/members", {"user_id": person.id}))
    card = ok(sam.api.get(f"/api/chat/people/{dana.id}"))
    assert card["full_name"] == "Dana Lee" and card["email"] is None
    assert [p["id"] for p in card["projects"]] == [shared["id"]]
    seen_by_admin = ok(ws.admin.api.get(f"/api/chat/people/{dana.id}"))
    assert seen_by_admin["email"] and {p["id"] for p in seen_by_admin["projects"]} >= {shared["id"], private["id"]}
    assert workspace().admin.api.get(f"/api/chat/people/{dana.id}").status_code == 404


def test_outsiders_cannot_use_any_chat_option(team):
    ws, dana, _, conv = team
    message, outsider = say(dana, conv, "Private"), ws.add_person()
    for call in (
        outsider.api.patch(f"/api/chat/messages/{message['id']}", {"body": "x"}),
        outsider.api.post(f"/api/chat/messages/{message['id']}/pin", {"pinned": True}),
        outsider.api.post(f"/api/chat/messages/{message['id']}/forward", {"user_ids": [dana.id]}),
        outsider.api.get(f"/api/chat/conversations/{conv['id']}/pinned"),
        outsider.api.get(f"/api/chat/conversations/{conv['id']}/search?q=private"),
        outsider.api.patch(f"/api/chat/conversations/{conv['id']}/settings", {"muted": True}),
    ):
        assert call.status_code == 404
