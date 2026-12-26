"""Cloud-key wallet hold, using native cron pause/resume and owner notices.

Only seeded cloud profiles opt in. A 402 never becomes a daily cron failure or
an untrusted provider error shown to the owner. The host's 0462 outbox owns the
single top-up notice. The supervisor's positive ledger/provider projection or a successful OpenRouter
request is refill proof. Listener responses must carry the host managed-funded
metadata marker and the request must start while held; subscription success and an ambiguous owner-notice `none` cannot release a hold.
"""
from pathlib import Path
import logging
import os
import threading
from typing import Any, Callable, Optional

logger = logging.getLogger(__name__)

REASON = 'atum-wallet-empty'

_HOOK_LOCK = threading.RLock()
_WALLET_CONFIG_PREDICATES: list[Callable[[dict[str, Any]], bool]] = []
_WALLET_JOB_FILTERS: list[Callable[[dict[str, Any], dict[str, Any]], bool]] = []


def register_wallet_config_predicate(fn: Optional[Callable[[dict[str, Any]], bool]]) -> None:
    """Register a predicate overriding whether wallet holds are enabled for a config."""
    if fn is None or not callable(fn):
        return
    with _HOOK_LOCK:
        if fn not in _WALLET_CONFIG_PREDICATES:
            _WALLET_CONFIG_PREDICATES.append(fn)


def unregister_wallet_config_predicate(fn: Optional[Callable[[dict[str, Any]], bool]]) -> None:
    """Remove a previously registered wallet config predicate (or clear all when None)."""
    with _HOOK_LOCK:
        if fn is None:
            _WALLET_CONFIG_PREDICATES.clear()
        elif fn in _WALLET_CONFIG_PREDICATES:
            _WALLET_CONFIG_PREDICATES.remove(fn)


def register_wallet_job_filter(fn: Optional[Callable[[dict[str, Any], dict[str, Any]], bool]]) -> None:
    """Register a filter overriding :func:`subject_to_hold` for cron jobs."""
    if fn is None or not callable(fn):
        return
    with _HOOK_LOCK:
        if fn not in _WALLET_JOB_FILTERS:
            _WALLET_JOB_FILTERS.append(fn)


def unregister_wallet_job_filter(fn: Optional[Callable[[dict[str, Any], dict[str, Any]], bool]]) -> None:
    """Remove a previously registered wallet job filter (or clear all when None)."""
    with _HOOK_LOCK:
        if fn is None:
            _WALLET_JOB_FILTERS.clear()
        elif fn in _WALLET_JOB_FILTERS:
            _WALLET_JOB_FILTERS.remove(fn)


def _config_enabled(config: Optional[dict[str, Any]]) -> bool:
    cfg = config or {}
    with _HOOK_LOCK:
        pred = _WALLET_CONFIG_PREDICATES[-1] if _WALLET_CONFIG_PREDICATES else None
    if pred is not None:
        return bool(pred(cfg))
    return cfg.get('atum_cloud', {}).get('model_key') is True


def enabled():
    from hermes_cli.config import load_config_readonly
    return _config_enabled(load_config_readonly())


def held():
    from hermes_constants import get_hermes_home
    return enabled() and (Path(get_hermes_home()) / 'cron' / REASON).exists()


def subject_to_hold(job: dict[str, Any], config: Optional[dict[str, Any]]) -> bool:
    cfg = config or {}
    with _HOOK_LOCK:
        job_filter = _WALLET_JOB_FILTERS[-1] if _WALLET_JOB_FILTERS else None
    if job_filter is not None:
        # Only an explicit exemption may release an existing wallet hold.
        return job_filter(job, cfg) is not False
    return job.get('deliver') != 'local'


def blocks_job(job: dict[str, Any]) -> bool:
    from hermes_cli.config import load_config_readonly
    return held() and subject_to_hold(job, load_config_readonly() or {})


def reconcile_exempt_jobs(config: Optional[dict[str, Any]] = None) -> list[str]:
    """Resume wallet-paused jobs no longer subject to a wallet hold, preserving owner pauses."""
    from cron import jobs
    from hermes_cli.config import load_config_readonly
    resumed: list[str] = []
    with jobs._jobs_lock():
        paused = [
            job for job in jobs.load_jobs()
            if not job.get('enabled', True) and job.get('paused_reason') == REASON
        ]
        if not paused:
            return []
        cfg = (load_config_readonly() or {}) if config is None else (config or {})
        wallet_enabled = _config_enabled(cfg)
        for job in paused:
            if wallet_enabled and subject_to_hold(job, cfg):
                continue
            try:
                if jobs.resume_job(job['id'], skip_missed=True, if_paused_reason=REASON) is not None:
                    resumed.append(job['id'])
            except ValueError:
                # Expired one-shots require explicit rearming; do not fail or warn on each tick.
                continue
            except Exception:
                logger.warning('Wallet exempt job resume failed; continuing recovery')
    return resumed


def set_funded(funded):
    from cron import jobs
    from hermes_cli.config import load_config_readonly
    from hermes_constants import get_hermes_home
    if not enabled():
        return
    marker = Path(get_hermes_home()) / 'cron' / REASON
    marker.parent.mkdir(parents=True, exist_ok=True)
    # Serialize the marker with the job transitions. A concurrent new hold must
    # not lose its marker to the previous recovery's cleanup.
    with jobs._jobs_lock():
        if not funded:
            marker.touch(mode=0o600, exist_ok=True)
        elif not marker.exists():
            return
        try:
            config = load_config_readonly() or {}
            for job in jobs.load_jobs():
                try:
                    if funded and job.get('paused_reason') == REASON:
                        jobs.resume_job(job['id'], skip_missed=True, if_paused_reason=REASON)
                    elif (
                        not funded
                        and not job.get('enabled', True)
                        and job.get('paused_reason') == REASON
                        and not subject_to_hold(job, config)
                    ):
                        try:
                            jobs.resume_job(job['id'], skip_missed=True, if_paused_reason=REASON)
                        except ValueError:
                            continue
                    elif not funded and job.get('enabled', True) and subject_to_hold(job, config):
                        jobs.pause_job(job['id'], reason=REASON)
                except Exception:
                    logger.warning('Wallet job transition failed; continuing recovery')
        finally:
            if funded:
                marker.unlink(missing_ok=True)


def managed_route(agent):
    route = os.environ.get('ATUM_MODEL_BASE_URL') or os.environ.get('ATUM_S2_MODEL_URL')
    return (bool(route) and str(getattr(agent, 'base_url', '')).rstrip('/') == route.rstrip('/')) or getattr(agent, 'provider', '') == 'openrouter'


def refused(agent, status):
    if status != 402 or not managed_route(agent) or not enabled():
        return False
    try:
        set_funded(False)
    except Exception:
        logger.warning("Wallet hold update failed")
    return True


def succeeded(agent, response=None):
    try:
        route = os.environ.get('ATUM_MODEL_BASE_URL') or os.environ.get('ATUM_S2_MODEL_URL')
        listener = bool(route) and str(getattr(agent, 'base_url', '')).rstrip('/') == route.rstrip('/')
        metadata = getattr(response, 'metadata', None)
        if isinstance(response, dict):
            metadata = response.get('metadata')
        if listener and (not isinstance(metadata, dict) or metadata.get('atum_wallet_funded') is not True):
            return
        if (managed_route(agent) and getattr(agent, '_atum_wallet_held_at_request', False) and held()):
            set_funded(True)
    except Exception:
        logger.warning('Wallet recovery update failed')
