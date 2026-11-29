"""Product labels for the managed ACP inventory and current-model fallback."""

import re
import unicodedata

ATUM_PROVIDERS = frozenset({"atum-managed", "atum-gateway"})

# Atum's served line-up, in picker order (apps/desktop/shared/matrix-models.ts MATRIX_MODEL_LINEUP).
# The aliases stay on the wire; each row shows the plain name of the model the alias serves, as the
# managed-model policy map states it (model-choice v1.5 policy-map.json `providerModel`). The
# product's model monikers are retired (owner, 2026-11-28). This inventory reads no live offer, so
# the names follow that policy; the desktop window names them from each live offer instead.
ATUM_LINEUP = (("nguyet-thuc", "GPT-6 Luna"), ("nhat-thuc", "GPT-6.1 Sol"))

# Names a profile may still hold from before the line-up; they run as the everyday model.
ATUM_RETIRED = {"binh-minh": "nguyet-thuc"}

# The neutral product word for one of Atum's rows whose plain name is not known.
ATUM_NAME_PENDING = "Atum"

# The retired moniker family, compared after folding case, diacritics and separators
# (apps/desktop/shared/matrix-models.ts RETIRED_MONIKERS): no matching text is ever a label.
_RETIRED_MONIKERS = ("nguyetthuc", "nhatthuc", "binhminh", "thaicuc")


def _fold(text: str) -> str:
    folded = "".join(ch for ch in unicodedata.normalize("NFD", text) if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", "", folded.replace("đ", "d").replace("Đ", "d").lower())


def is_retired_moniker(text: str) -> bool:
    folded = _fold(str(text or ""))
    return any(moniker in folded for moniker in _RETIRED_MONIKERS)


def model_display_name(provider: str, model: str, fallback: str) -> str:
    if provider in ATUM_PROVIDERS:
        # A retired alias runs as the everyday model, so it reads as that model's plain name
        # (`binh-minh` -> "GPT-6 Luna"), never as a moniker or another model family.
        named = dict(ATUM_LINEUP).get(ATUM_RETIRED.get(model, model))
        if named:
            return named
    return ATUM_NAME_PENDING if is_retired_moniker(fallback) else fallback
