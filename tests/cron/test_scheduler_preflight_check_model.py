"""Unit tests for the neutral ``check_model`` seam in ``cron.scheduler_preflight``."""

from unittest.mock import patch

from cron.scheduler_preflight import _preflight_job_config


def test_preflight_checks_provider_key_by_default():
    job = {"id": "job-1", "prompt": "hi", "deliver": "local"}
    cfg = {}
    with patch("cron.scheduler_preflight._preflight_check_provider_key", return_value="missing key") as key_check, \
         patch("cron.scheduler_preflight._preflight_check_skills", return_value=None) as skills_check, \
         patch("cron.scheduler_preflight._preflight_check_delivery", return_value=None) as delivery_check:
        assert _preflight_job_config(job, cfg) == "missing key"
        key_check.assert_called_once_with(job, cfg)
        skills_check.assert_not_called()
        delivery_check.assert_not_called()


def test_preflight_skips_provider_key_when_check_model_is_false():
    job = {"id": "job-2", "prompt": "hi", "deliver": "local"}
    cfg = {}
    with patch("cron.scheduler_preflight._preflight_check_provider_key", return_value="missing key") as key_check, \
         patch("cron.scheduler_preflight._preflight_check_skills", return_value=None) as skills_check, \
         patch("cron.scheduler_preflight._preflight_check_delivery", return_value=None) as delivery_check:
        assert _preflight_job_config(job, cfg, check_model=False) is None
        key_check.assert_not_called()
        skills_check.assert_called_once_with(job)
        delivery_check.assert_called_once_with(job)


def test_preflight_still_enforces_skills_and_delivery_when_check_model_is_false():
    job = {"id": "job-3", "prompt": "hi", "deliver": "telegram"}
    cfg = {}
    with patch("cron.scheduler_preflight._preflight_check_provider_key", return_value="missing key") as key_check, \
         patch("cron.scheduler_preflight._preflight_check_skills", return_value="skill missing") as skills_check, \
         patch("cron.scheduler_preflight._preflight_check_delivery", return_value="delivery bad") as delivery_check:
        assert _preflight_job_config(job, cfg, check_model=False) == "skill missing"
        key_check.assert_not_called()
        skills_check.assert_called_once_with(job)
        delivery_check.assert_not_called()

    with patch("cron.scheduler_preflight._preflight_check_provider_key", return_value="missing key") as key_check, \
         patch("cron.scheduler_preflight._preflight_check_skills", return_value=None) as skills_check, \
         patch("cron.scheduler_preflight._preflight_check_delivery", return_value="delivery bad") as delivery_check:
        assert _preflight_job_config(job, cfg, check_model=False) == "delivery bad"
        key_check.assert_not_called()
        skills_check.assert_called_once_with(job)
        delivery_check.assert_called_once_with(job)
