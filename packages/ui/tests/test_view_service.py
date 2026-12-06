"""视图服务：views / view / event 的批更新形状与 handler 生命周期。"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, cast

import pytest

from omora.core.context import Context
from omora.core.kernel import Kernel
from omora.sdk.ui import Button, Row, Text
from omora.ui import Ui, UiPlugin


class _ViewPlugin:
    def __init__(self, build: Callable[[], Any], name: str = "viewer") -> None:
        self.name = name
        self._build = build

    def apply(self, ctx: Context) -> None:
        ui: Ui = ctx.resolve("ui")
        ui.add_view(ctx, "main", "首页", self._build, icon="ideas")


def _walk(node: dict[str, Any]) -> list[dict[str, Any]]:
    found = [node]
    for child in cast(list[dict[str, Any]], node["layout"]):
        found.extend(_walk(child))
    return found


def _handler(node: dict[str, Any], event: str = "click") -> str | None:
    found = cast(dict[str, str], node.get("on", {})).get(event)
    if found is not None:
        return found
    for child in cast(list[dict[str, Any]], node["layout"]):
        value = _handler(child, event)
        if value is not None:
            return value
    return None


def test_views_and_view_tree() -> None:
    seen: list[dict[str, Any]] = []

    def bump(payload: dict[str, Any]) -> None:
        seen.append(payload)

    plugin = _ViewPlugin(lambda: Row(Text("标题"), Button("点", on_click=bump)))
    kernel = Kernel()
    kernel.install(UiPlugin())
    kernel.install(plugin)
    ui: Ui = kernel.resolve("ui")

    assert ui.views() == {
        "kind": "views",
        "views": [{"name": "main", "title": "首页", "icon": "ideas"}],
    }

    payload = ui.view("main")
    root = cast(dict[str, Any], payload["root"])
    assert payload["kind"] == "tree"
    assert root["kind"] == "row"
    assert root["chain"].endswith("." + root["id"])
    assert all(child["chain"].startswith(root["chain"] + ".") for child in root["layout"])
    assert getattr(plugin, "_build", None) is not None

    handler = _handler(root)
    assert handler is not None
    frame = ui.event(handler, {"value": 1})
    assert seen == [{"value": 1}]
    assert frame == {"kind": "updates", "view": "main", "updates": []}


def test_view_tags_nodes_for_updates() -> None:
    holder: dict[str, Any] = {}

    def build() -> Row:
        holder["button"] = Button("点")
        return Row(holder["button"])

    kernel = Kernel()
    kernel.install(UiPlugin())
    kernel.install(_ViewPlugin(build))
    ui: Ui = kernel.resolve("ui")

    root = cast(dict[str, Any], ui.view("main")["root"])

    button = holder["button"]
    assert button._view_node_id == root["layout"][0]["id"]
    assert button._view_name == "main"


def test_unknown_view_and_duplicate_view() -> None:
    kernel = Kernel()
    kernel.install(UiPlugin())
    kernel.install(_ViewPlugin(lambda: Text("x")))
    ui: Ui = kernel.resolve("ui")

    with pytest.raises(LookupError):
        ui.view("nope")

    ctx = Context(name="dup")
    ui.add_view(ctx, "other", "另一页", lambda: Text("y"))
    with pytest.raises(ValueError, match="视图重复登记"):
        ui.add_view(ctx, "other", "另一页", lambda: Text("y"))


def test_uninstall_removes_view() -> None:
    kernel = Kernel()
    kernel.install(UiPlugin())
    kernel.install(_ViewPlugin(lambda: Text("x")))
    ui: Ui = kernel.resolve("ui")
    assert ui.views()["views"]

    kernel.uninstall("viewer")

    assert ui.views() == {"kind": "views", "views": []}
