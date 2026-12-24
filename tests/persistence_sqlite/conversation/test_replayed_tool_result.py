"""Replayed tool results preserve the provider wire prefix (including ``name``)."""

from __future__ import annotations

from persistence.conversation.messages import NewMessage
from persistence_assembly import open_persistence, profile_scope
from tests.fixtures.storage_seed import seed_session


def test_replayed_tool_result_matches_the_live_message(tmp_path):
    """A resumed tool result preserves the provider wire prefix."""
    from agent.tool_dispatch_helpers import make_tool_result_message

    live = make_tool_result_message("memory", '{"success": true}', "call_1")
    with open_persistence(profile_scope(home=tmp_path)) as store:
        seed_session(store, "s1", "cli")
        store.messages.append(
            "s1",
            NewMessage(
                role="tool",
                content=live["content"],
                tool_call_id=live["tool_call_id"],
                tool_name=live["tool_name"],
            ),
        )
        (replayed_msg,) = store.messages.read_conversation("s1")
        replayed = replayed_msg.as_openai_message()

    bookkeeping = {"message_uid", "tool_name", "timestamp"}

    def wire(message):
        return {
            key: value
            for key, value in message.items()
            if key not in bookkeeping and not key.startswith("_")
        }

    assert wire(replayed) == wire(live)
