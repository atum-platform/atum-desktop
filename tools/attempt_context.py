"""Dispatch receipts shared by tool calls and their registry handlers.

A draining worker may have loaded the old tools.context before an in-place
update. Keep this newer binding independent so the original permissions
and interrupt state stay in that worker's context.
"""

from __future__ import annotations

import contextvars
from collections.abc import Callable
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from tools.context import CallIds


before_tool_handler: contextvars.ContextVar[Callable[[CallIds], None] | None] = contextvars.ContextVar(
    "before_tool_handler", default=None,
)


class ToolNotStarted(RuntimeError):
    """Raised by ``before_tool_handler`` to keep a handler from starting: an expected refusal the model
    reads as the call's result, not a dispatch crash."""
