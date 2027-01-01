"""One agent's picker inputs for a scheduled Mac refresh, without starting the dashboard."""

import asyncio
import contextlib
import json
import os
import re
import sys


def _pick(row, *keys):
    if not isinstance(row, dict):
        raise ValueError("invalid catalog row")
    return {key: row[key] for key in keys if key in row}


def _models(row):
    if not isinstance(row.get("models"), list):
        raise ValueError("invalid model list")
    public = _pick(row, "slug", "id", "name", "label", "authenticated", "is_current")
    public["models"] = [m for m in row["models"] if isinstance(m, str)]
    capabilities = row.get("capabilities") or {}
    public["capabilities"] = {
        model: _pick(capabilities[model], "efforts")
        for model in public["models"] if isinstance(capabilities.get(model), dict)
    }
    return public


async def read_catalog(home):
    # Same profile, dotenv and external secret bootstrap as `hermes serve`.
    import hermes_cli.main
    from hermes_cli.web_routers import config_env, models, oauth, profiles
    from hermes_cli.web_server_profiles import _resolve_profile_dir

    listing = await profiles.list_profiles_endpoint()
    name, = (entry["name"] for entry in listing["profiles"] if isinstance(entry.get("path"), str)
             and os.path.isabs(entry["path"]) and os.path.normpath(entry["path"]) == home)
    if (not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,199}", name) or name == "all"
            or os.environ["HERMES_HOME"] != home or not os.path.samefile(_resolve_profile_dir(name), home)):
        raise ValueError("unavailable profile")

    options = await models.get_model_options(profile=name, explicit_only=True, include_unconfigured=True)
    plans = await oauth.list_oauth_providers(profile=name)
    keys = config_env._get_env_vars_sync(name, include_channels=False)
    endpoints = config_env.list_custom_endpoints(profile=name)
    info = models.get_model_info(profile=name)
    return project_catalog(options, plans, keys, endpoints, info)


def project_catalog(options, plans, keys, endpoints, info):
    # Never serialize the REST responses directly. They include credential previews,
    # endpoint addresses, local paths and provider diagnostics.
    if not all(isinstance(rows, list) for rows in
               (options["providers"], plans["providers"], endpoints["endpoints"])):
        raise ValueError("invalid provider catalog")
    return {
        "options": {"providers": [_models(p) for p in options["providers"]]},
        "oauth": {"providers": [
            _pick(p, "id", "name", "flow", "disconnectable") | {"status": _pick(p["status"], "logged_in")}
            for p in plans["providers"]
        ]},
        "env": {
            k: _pick(v, "category", "provider", "is_password", "advanced", "is_set")
            for k, v in keys.items() if v["category"] == "provider" and v["is_password"] is True
        },
        "endpoints": {"endpoints": [_models(p) for p in endpoints["endpoints"]]},
        "info": _pick(info, "model", "provider") | {
            "capabilities": _pick(info.get("capabilities") or {}, "supports_reasoning")
        },
    }


if __name__ == "__main__":
    with open(os.devnull, "w", encoding="utf-8") as quiet, contextlib.redirect_stdout(quiet):
        catalog = asyncio.run(read_catalog(os.environ["HERMES_HOME"]))
    json.dump(catalog, sys.stdout, allow_nan=False, separators=(",", ":"))
