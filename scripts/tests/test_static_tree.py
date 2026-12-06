"""构建期视图输入：顺序、默认页、确定性文本。"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import static_tree

from omora.core.kernel import Kernel
from omora.sdk.tree import parse_node
from omora.sdk.ui import Column, Page, Text
from omora.ui import UiPlugin


def _body(text: str) -> Callable[[], Page]:
    def build() -> Page:
        return Page(Column(Text(text)))

    return build


class _Views:
    def __init__(self, names: tuple[str, ...]) -> None:
        self.name = "views"
        self._names = names

    def apply(self, ctx: Any) -> None:
        ui = ctx.resolve("ui")
        for name in self._names:
            ui.add_view(ctx, name, name, _body(name))


def _kernel(*names: str) -> Kernel:
    kernel = Kernel()
    kernel.install(UiPlugin())
    kernel.install(_Views(names))
    return kernel


def test_collect_keeps_view_order_and_default() -> None:
    payload = static_tree.collect(_kernel("ideas", "projects"))

    assert payload["format"] == "omora.view.build/1"
    assert payload["default"] == "ideas"
    assert [view["name"] for view in payload["views"]] == ["ideas", "projects"]
    assert [view["route"] for view in payload["views"]] == ["/ideas", "/projects"]


def test_collect_outputs_valid_page_trees_with_snapshots() -> None:
    payload = static_tree.collect(_kernel("ideas", "projects"))

    for view in payload["views"]:
        parse_node(view["root"])
        assert view["root"]["kind"] == "column"
        assert "data" not in view


def test_render_file_is_stable_and_ends_with_newline() -> None:
    payload = static_tree.collect(_kernel("ideas"))

    first = static_tree.render_file(payload)
    second = static_tree.render_file(static_tree.collect(_kernel("ideas")))

    assert first == second
    assert first.endswith("\n")


def test_committed_input_matches_the_generator() -> None:
    with static_tree.system_kernel() as kernel:
        payload = static_tree.collect(kernel)

    assert static_tree.OUT.read_text(encoding="utf-8") == static_tree.render_file(payload)
