"""作者 API：Data / For / data / update / refresh 的行为。"""

from __future__ import annotations

from typing import Any, cast

import pytest

from omora.core.context import Context
from omora.core.kernel import Kernel
from omora.sdk import Data, For, data, item, refresh, update
from omora.sdk.ui import Button, Column, Row, Text
from omora.ui import Ui, UiPlugin


class _ViewPlugin:
    name = "viewer"

    def __init__(self) -> None:
        self.feed = Data("ideas.feed")
        self.button = Button("点", on_click=self.bump)
        self.title = Text("标题")

    def apply(self, ctx: Context) -> None:
        ui: Ui = ctx.resolve("ui")
        ui.add_view(ctx, "main", "首页", self.build)

    def build(self) -> Column:
        self.button = Button("点", on_click=self.bump)
        self.title = Text("标题及")
        rename = Button("改名", on_click=self.rename)
        reload = Button("刷新", on_click=self.refresh)
        return Column(
            For(self.feed, item=Row(Text(item.title))),
            self.title,
            self.button,
            rename,
            reload,
        )

    def bump(self, _payload: dict[str, Any]) -> None:
        data(self.feed, items=[{"id": "1", "template": "item", "title": "新"}])

    def rename(self, _payload: dict[str, Any]) -> None:
        update(self.title, Text("新标题"))

    def refresh(self, _payload: dict[str, Any]) -> None:
        refresh()


def _walk(node: dict[str, Any]) -> list[dict[str, Any]]:
    found = [node]
    for child in cast(list[dict[str, Any]], node["layout"]):
        found.extend(_walk(child))
    return found


def _find(node: dict[str, Any], kind: str) -> dict[str, Any] | None:
    return next((child for child in _walk(node) if child["kind"] == kind), None)


def _handler(node: dict[str, Any], text: str) -> str:
    for child in _walk(node):
        if child["kind"] == "button" and child["settings"].get("text") == text:
            handler = cast(dict[str, str], child["on"]).get("click")
            if handler is not None:
                return handler
    raise AssertionError(f"没有按钮 {text}")


def _kernel() -> tuple[Kernel, _ViewPlugin, Ui]:
    plugin = _ViewPlugin()
    kernel = Kernel()
    kernel.install(UiPlugin())
    kernel.install(plugin)
    return kernel, plugin, kernel.resolve("ui")


def test_for_projects_item_fields_into_bind() -> None:
    _, plugin, ui = _kernel()

    root = cast(dict[str, Any], ui.view("main")["root"])
    collection = next(
        (child for child in _walk(root) if "collection" in child),
        None,
    )
    assert collection is not None
    assert collection["collection"]["source"] == "ideas.feed"
    template = collection["collection"]["templates"]["item"]
    text = _find(template, "text")
    assert text is not None
    assert text["bind"] == {"text": "item.title"}
    assert text["settings"] == {}
    assert plugin.feed.name == "ideas.feed"


def test_data_in_event_returns_one_batch_and_snapshots_for_next_view() -> None:
    _, _, ui = _kernel()
    root = cast(dict[str, Any], ui.view("main")["root"])
    handler = _handler(root, "点")

    frame = ui.event(handler, {})

    assert frame["view"] == "main"
    assert [update["kind"] for update in frame["updates"]] == ["data"]
    assert frame["updates"][0]["items"][0]["title"] == "新"

    payload = ui.view("main")
    assert payload["data"]["ideas.feed"]["items"][0]["title"] == "新"


def test_update_replaces_a_node_by_handle() -> None:
    _, plugin, ui = _kernel()
    root = cast(dict[str, Any], ui.view("main")["root"])
    title = cast(Any, plugin.title)
    old_id = title._view_node_id
    handler = _handler(root, "改名")

    frame = ui.event(handler, {})

    assert [update["kind"] for update in frame["updates"]] == ["node"]
    changed = frame["updates"][0]
    assert changed["id"] == old_id
    assert changed["root"]["kind"] == "text"
    assert changed["root"]["settings"]["text"] == "新标题"
    assert title._view_name == "main"


def test_refresh_returns_a_full_tree() -> None:
    _, _, ui = _kernel()
    root = cast(dict[str, Any], ui.view("main")["root"])
    handler = _handler(root, "刷新")

    frame = ui.event(handler, {})

    assert [update["kind"] for update in frame["updates"]] == ["tree"]
    assert frame["updates"][0]["root"]["kind"] == "column"


def test_data_requires_exactly_one_payload() -> None:
    _, plugin, _ = _kernel()
    with pytest.raises(ValueError, match="items / value"):
        data(plugin.feed)
    with pytest.raises(ValueError, match="items / value"):
        data(plugin.feed, items=[], value=None)


def test_async_data_pushes_ui_changed() -> None:
    class _Net:
        def __init__(self) -> None:
            self.events: list[tuple[str, dict[str, Any]]] = []

        def emit(self, topic: str, payload: dict[str, Any], *, coalesce: bool = False) -> None:
            self.events.append((topic, payload))

    net = _Net()
    plugin = _ViewPlugin()
    kernel = Kernel(services={"net": net})
    kernel.install(UiPlugin())
    kernel.install(plugin)
    ui: Ui = kernel.resolve("ui")
    ui.view("main")

    data(plugin.feed, items=[{"id": "1", "template": "item", "title": "异步"}])

    assert net.events[-1][0] == "ui.changed"
    assert net.events[-1][1]["view"] == "main"
    assert net.events[-1][1]["updates"][0]["kind"] == "data"
    assert ui.view("main")["data"]["ideas.feed"]["items"][0]["title"] == "异步"
