"""Dialog 节点：作者 API 与线上形状。"""

from __future__ import annotations

from typing import Any, cast

from omora.sdk.tree_build import build_page
from omora.sdk.ui import Dialog, Page, Text


def _built(page: Page) -> dict[str, Any]:
    built = build_page(
        name="ideas",
        title="灵感",
        route="/ideas",
        page=page,
        owner="test",
        nav=[],
        register=lambda _callback, node_id, event: f"tree:{node_id}:{event}",
    )
    return cast(dict[str, Any], built["partials"][-1]["root"])


def test_dialog_builds_kind_settings_and_close_event() -> None:
    seen: list[dict[str, Any]] = []
    root = _built(
        Page(content=Dialog(Text("确定吗？"), open=True, label="确认", on_close=seen.append))
    )

    assert root["kind"] == "dialog"
    assert root["settings"] == {"open": True, "label": "确认"}
    assert root["on"]["close"].startswith("tree:")
    assert [child["kind"] for child in root["layout"]] == ["text"]


def test_a_dialog_is_closed_by_default() -> None:
    root = _built(Page(content=Dialog(Text("内容"))))

    assert root["settings"] == {"open": False}
    assert root["on"] == {}
