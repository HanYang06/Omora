"""新视图路径：ideas 只交页树 + Data，引擎负责 root。"""

from __future__ import annotations

from pathlib import Path
from typing import Any, cast

from omora.core.kernel import Kernel
from omora.ideas import IdeasPlugin
from omora.media import MediaPlugin
from omora.store import StorePlugin
from omora.ui import UiPlugin


def _kernel(tmp_path: Path) -> Kernel:
    kernel = Kernel()
    kernel.install(StorePlugin(path=str(tmp_path / "omora.db")))
    kernel.install(MediaPlugin(root=str(tmp_path / "media")))
    kernel.install(UiPlugin())
    kernel.install(IdeasPlugin())
    return kernel


def _walk(node: dict[str, Any]) -> list[dict[str, Any]]:
    found = [node]
    for child in cast(list[dict[str, Any]], node["layout"]):
        found.extend(_walk(child))
    collection = node.get("collection")
    if isinstance(collection, dict):
        for template in cast(dict[str, dict[str, Any]], collection.get("templates", {})).values():
            found.extend(_walk(template))
    return found


def _collection(root: dict[str, Any], source: str) -> dict[str, Any]:
    for node in _walk(root):
        collection = node.get("collection")
        if isinstance(collection, dict) and collection.get("source") == source:
            return node
    raise AssertionError(f"没有集合 {source}")


def _handler(node: dict[str, Any], text: str) -> str:
    for child in _walk(node):
        if child["kind"] == "button" and child["settings"].get("text") == text:
            return str(child["on"]["click"])
        if child["kind"] == "tile" and child["settings"].get("title") == text:
            return str(child["on"]["click"])
    raise AssertionError(f"没有入口 {text}")


def test_views_lists_ideas_and_view_carries_page_tree_and_data(tmp_path: Path) -> None:
    ui: Any = _kernel(tmp_path).resolve("ui")

    assert ui.views()["views"] == [{"name": "ideas", "title": "灵感", "icon": "ideas"}]

    payload = ui.view("ideas")
    root = cast(dict[str, Any], payload["root"])
    assert root["kind"] == "split"
    assert payload["data"]["ideas.rail"] == {"items": []}
    assert payload["data"]["ideas.feed"] == {"items": []}

    rail = _collection(root, "ideas.rail")
    template = rail["collection"]["templates"]["item"]
    assert template["kind"] == "item"
    assert template["bind"] == {"title": "item.title", "meta": "item.meta"}


def test_new_path_captures_text_and_opens_detail(tmp_path: Path) -> None:
    ui: Any = _kernel(tmp_path).resolve("ui")
    root = cast(dict[str, Any], ui.view("ideas")["root"])

    ui.event(_handler(root, "文字"), {})
    workspace = cast(dict[str, Any], ui.view("ideas")["root"])
    input_node = next(node for node in _walk(workspace) if node["kind"] == "input")
    frame = ui.event(str(input_node["on"]["submit"]), {"value": "第一条"})

    assert frame["kind"] == "updates"
    assert any(update["kind"] == "tree" for update in frame["updates"])
    payload = ui.view("ideas")
    assert payload["data"]["ideas.feed"]["items"][0]["title"] == "第一条"
    assert payload["data"]["ideas.rail"]["items"][0]["title"] == "第一条"
