"""Which cron execution the current code runs inside, for plugins (``ctx.current_cron_execution()``).

The scheduler binds it once it has won the execution's ``claimed`` → ``running`` transition (or a
restart-safe worker adopted it) and resets it when the fire ends. It is a ContextVar, so it follows
the agent onto the threads the scheduler already runs it on via ``contextvars.copy_context()`` and
never leaks to another concurrently firing job or profile. Model output cannot reach it: tool
subprocesses do not share the interpreter. Delegated children read ``None`` — they are not the
scheduled occurrence.
"""
from __future__ import annotations

from contextvars import ContextVar, Token
from dataclasses import dataclass
from typing import Any, Mapping, Optional


@dataclass(frozen=True)
class CronExecution:
    job_id: str
    job_name: str
    execution_id: str
    source: str  # "builtin" (ticker), "direct" (manual run / dashboard Run now), provider name...
    scheduled_instant: Optional[str]  # the occurrence fired; None for an off-schedule run
    started_at: Optional[str]
    profile: str


@dataclass(frozen=True)
class _BoundCronExecution:
    execution: CronExecution
    delivery_job: dict[str, Any]
    home_key: str


_CURRENT: ContextVar[Optional[_BoundCronExecution]] = ContextVar(
    "hermes_cron_execution", default=None,
)


def enter_cron_execution(job: Mapping[str, Any], execution_id: str, record: Mapping[str, Any]) -> Token:
    """Bind this fire's identity from *record*, the ledger row of the running transition."""
    from cron.scheduler_delivery import _snapshot_delivery_job
    from hermes_cli.profiles import current_profile_name
    from hermes_constants import hermes_home_key

    execution = CronExecution(
        job_id=str(job["id"]),
        job_name=str(job.get("name") or job["id"]),
        execution_id=str(execution_id),
        source=str(record.get("source") or ""),
        scheduled_instant=record.get("scheduled_instant"),
        started_at=record.get("started_at"),
        profile=current_profile_name("default") or "default",
    )
    return _CURRENT.set(_BoundCronExecution(execution, _snapshot_delivery_job(job), hermes_home_key()))


def exit_cron_execution(token: Optional[Token]) -> None:
    if token is not None:
        _CURRENT.reset(token)


def _current_bound() -> Optional[_BoundCronExecution]:
    from agent.delegation_context import is_delegated_child_context

    from hermes_constants import hermes_home_key

    bound = _CURRENT.get()
    if bound is None or is_delegated_child_context() or bound.home_key != hermes_home_key():
        return None
    return bound


def current_cron_execution() -> Optional[CronExecution]:
    bound = _current_bound()
    return bound.execution if bound is not None else None


def _current_cron_execution_job() -> Optional[dict[str, Any]]:
    """Delivery-relevant snapshot of the firing job bound in this context, or ``None`` outside a
    cron run or inside a delegated child."""
    bound = _current_bound()
    return bound.delivery_job if bound is not None else None


def execution_answer_path(home, execution_id: str):
    """Safe artifact path even for a trusted external scheduler's opaque ID."""
    import hashlib
    from pathlib import Path
    return Path(home) / "cron" / "execution-answers" / (hashlib.sha256(execution_id.encode()).hexdigest() + ".json")


def save_execution_answer(answer: str, *, has_run_document: bool = True) -> None:
    """Persist an exact attempt's answer before ledger settlement (not a verdict by itself).

    Generic artifact, independent of delivery/archive filenames. Readers must require
    the matching ledger row to be completed; interrupted artifacts are never success.
    """
    import json
    import os
    import sys
    from dataclasses import asdict
    from pathlib import Path
    from hermes_constants import get_hermes_home
    identity = current_cron_execution()
    if identity is None:
        return
    directory = Path(get_hermes_home()) / "cron" / "execution-answers"
    directory.mkdir(parents=True, exist_ok=True)
    target = execution_answer_path(get_hermes_home(), identity.execution_id)
    with target.open("x", encoding="utf-8") as stream:
        json.dump({"identity": asdict(identity), "answer": answer, "has_run_document": has_run_document}, stream)
        stream.flush()
        os.fsync(stream.fileno())
    if sys.platform != "win32":
        fd = os.open(directory, os.O_RDONLY)  # windows-footgun: ok — guarded by sys.platform != "win32"
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def save_execution_document(document: str) -> None:
    """Reuse the native length-framed archive reader for an execution artifact."""
    if current_cron_execution() is None:
        return
    from cron.scheduler_prompt import _archive_answer
    answer = _archive_answer(document)
    if answer is None and document.endswith("## Response\n\n[SILENT]\n"):
        answer = "[SILENT]"
    save_execution_answer(answer or "", has_run_document=bool(document))


def prune_execution_answers(job_id: str, keep: int) -> None:
    """Best-effort per-job retention matching native run-output retention."""
    import json
    from hermes_constants import get_hermes_home
    if keep <= 0:
        return
    try:
        directory = get_hermes_home() / "cron" / "execution-answers"
        files = []
        for path in directory.glob("*.json"):
            try:
                if json.loads(path.read_text(encoding="utf-8-sig"))["identity"]["job_id"] == job_id:
                    files.append(path)
            except (OSError, ValueError, KeyError, TypeError):
                continue
        files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        for path in files[keep:]:
            path.unlink(missing_ok=True)
    except OSError:
        import logging
        logging.getLogger(__name__).debug("Could not prune cron execution answers", exc_info=True)
