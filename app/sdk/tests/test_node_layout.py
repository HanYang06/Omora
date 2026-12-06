"""布局描述符：placed() 写入 slot，tree_build 带到线上，解析不丢字段。"""

from __future__ import annotations

from typing import Any

import pytest

from omora.sdk.node_layout import placed
from omora.sdk.tree import Placement, parse_node
from omora.sdk.tree_build import build_page
from omora.sdk.ui import Column, Page, Row, Text


def test_placed_writes_the_slot_spec() -> None:
    node = placed(Row(Text("甲")), flow="row-wrap", gap="var(--s2)", scroll="y")

    assert getattr(node, "slot_spec", {}) == {"flow": "row-wrap", "gap": "var(--s2)", "scroll": "y"}


def test_placed_validates_enums_and_span() -> None:
    with pytest.raises(ValueError, match="flow"):
        placed(Row(Text("甲")), flow="diagonal")
    with pytest.raises(ValueError, match="span"):
        placed(Column(), span=0)


def test_tree_build_carries_the_slot() -> None:
    built: dict[str, Any] = build_page(
        name="ideas",
        title="灵感",
        route="/ideas",
        page=Page(content=placed(Row(Text("甲")), flow="row-wrap", gap=6)),
        owner="test",
        nav=[],
    )

    root = built["partials"][-1]["root"]

    assert root["slot"] == {"flow": "row-wrap", "gap": 6}


def test_parse_node_keeps_every_layout_field() -> None:
    record = {
        "id": "1111111111111111",
        "chain": "1111111111111111",
        "kind": "row",
        "order": 10,
        "layout": [],
        "settings": {},
        "bind": {},
        "on": {},
        "emit": {},
        "slot": {
            "size": {"width": 56},
            "align": "center",
            "flow": "row-wrap",
            "gap": 6,
            "justify": "between",
            "items": "center",
            "scroll": "y",
        },
    }

    node = parse_node(record)

    assert node.slot == Placement(
        size={"width": 56},
        align="center",
        flow="row-wrap",
        gap=6,
        justify="between",
        items="center",
        scroll="y",
    )
