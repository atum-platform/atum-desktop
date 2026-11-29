"""A session on Atum's provider offers Atum's line-up, never the profile's raw inventory."""

from unittest.mock import patch

from acp_adapter.model_catalog import build_model_state
from acp_adapter.model_labels import is_retired_moniker, model_display_name


def test_atum_session_lists_only_the_lineup_by_plain_model_name():
    with patch("hermes_cli.inventory.build_models_payload") as inventory:
        state = build_model_state("nguyet-thuc", "atum-managed", "")
    inventory.assert_not_called()
    assert [(m.model_id, m.name) for m in state.available_models] == [
        ("atum-managed:nguyet-thuc", "GPT-6 Luna"),
        ("atum-managed:nhat-thuc", "GPT-6.1 Sol"),
    ]
    assert state.current_model_id == "atum-managed:nguyet-thuc"


def test_retired_atum_name_selects_the_everyday_model():
    state = build_model_state("binh-minh", "atum-gateway", "")
    assert state.current_model_id == "atum-gateway:nguyet-thuc"
    assert state.current_model_id in {m.model_id for m in state.available_models}


def test_r3_p3_retired_alias_reads_as_the_everyday_models_plain_name():
    # `binh-minh` runs as the everyday model: it reads "GPT-6 Luna", never "Gemini" or a moniker.
    assert model_display_name("atum-managed", "binh-minh", "Bình Minh 1.1") == "GPT-6 Luna"
    assert model_display_name("atum-gateway", "binh-minh", "binh-minh") == "GPT-6 Luna"


def test_r3_p3_no_fallback_label_carries_a_retired_moniker():
    for label in ("Nguyệt Thực 1.3", "NHAT_THUC", "atum · thai-cuc", "Bình   Minh"):
        assert is_retired_moniker(label)
        assert model_display_name("atum-managed", "zeta", label) == "Atum"
        assert model_display_name("openrouter", "x", label) == "Atum"
    assert model_display_name("openrouter", "x", "Claude Opus 5.5") == "Claude Opus 5.5"
    assert not is_retired_moniker("Bình An")
