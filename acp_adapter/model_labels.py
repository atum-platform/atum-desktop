"""Product labels for the managed ACP inventory and current-model fallback."""

ATUM_PROVIDERS = frozenset({"atum-managed", "atum-gateway"})

# Atum's served line-up, in picker order (apps/desktop/shared/matrix-models.ts MATRIX_MODEL_LINEUP),
# by the models' real names: the branded monikers were retired on 2026-11-27. The aliases stay.
ATUM_LINEUP = (("nguyet-thuc", "GPT-6 Luna"), ("nhat-thuc", "GPT-6.1 Terra"))

# Names a profile may still hold from before the line-up; they run as the everyday model.
ATUM_RETIRED = {"binh-minh": "nguyet-thuc"}


def model_display_name(provider: str, model: str, fallback: str) -> str:
    if provider in ATUM_PROVIDERS:
        return dict(ATUM_LINEUP).get(model, fallback)
    return fallback
