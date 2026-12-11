"""The desktop renderer's Matrix HTML fixtures are this adapter's real output.

``apps/desktop/src/matrix/rich-text/fixture/adapter-output.json`` feeds the desktop typed rich-text
reader's tests (inline and display maths, multiline equations, fenced code, SQL dollar literals, Mermaid). This test keeps
it honest: every stored ``formatted_body`` and ``body`` must be exactly what
``MatrixAdapter._build_text_message_content`` produces for its Markdown today.

Regenerate after an intended adapter change with::

    python tests/gateway/test_matrix_rich_text_fixture.py --write
"""

import json
import sys
from pathlib import Path

from gateway.config import PlatformConfig
from plugins.platforms.matrix.adapter import MatrixAdapter

FIXTURE = Path(__file__).resolve().parents[2] / "apps/desktop/src/matrix/rich-text/fixture/adapter-output.json"

SAMPLES = {
    "inline_maths": "Euler wrote $e^{i\\pi} + 1 = 0$ and prices stay at $5 or $6.",
    "display_maths": "The area is\n\n$$A = \\pi r^2$$\n\nfor a circle of radius $r$.",
    "fenced_code": "Run this:\n\n```python\ndef add(a, b):\n    return a + b  # <sum>\n```\n",
    "sql_literal": "Query:\n\n```sql\nSELECT $$hello$$;\n```",
    "multiline_maths": "An equation:\n\n$$\na + b = c\n$$\n\nafter.",
    "sql_space": "```sql\nSELECT $$ $$ AS separator;\n```",
    "aligned_maths": "$$\n" + r"\begin{aligned}" + "\n" + r"a &= b \\" + "\nc &= d\n" + r"\end{aligned}" + "\n$$",
    "crlf_maths": "$$\r\nx+y\r\n$$",
    "mermaid": "```mermaid\ngraph TD\n  A[Start] --> B{Ready?}\n  B -->|yes| C[Done]\n```\n",
}


def _adapter() -> MatrixAdapter:
    return MatrixAdapter(PlatformConfig(
        enabled=True, token="syt_test_token",
        extra={"homeserver": "https://matrix.example.org", "user_id": "@bot:example.org"}))


def _render() -> list[dict[str, str]]:
    adapter = _adapter()
    rendered = []
    for name, markdown in SAMPLES.items():
        content = adapter._build_text_message_content(markdown)
        rendered.append({
            "name": name,
            "markdown": markdown,
            "body": content["body"],
            "format": content.get("format", ""),
            "formatted_body": content.get("formatted_body", ""),
        })
    return rendered


def test_desktop_rich_text_fixture_is_the_adapters_current_output():
    stored = json.loads(FIXTURE.read_text(encoding="utf-8"))
    assert stored == _render()
    for entry in stored:
        assert entry["format"] == "org.matrix.custom.html"


if __name__ == "__main__" and "--write" in sys.argv:
    FIXTURE.write_text(json.dumps(_render(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
