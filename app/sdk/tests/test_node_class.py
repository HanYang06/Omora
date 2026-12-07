"""节点 class：SDK 产 token，引擎只贴 class，不接收声明块。"""

from __future__ import annotations

from typing import Any, cast

import pytest

from omora.sdk.node_class import cls
from omora.sdk.tree import TreeError, parse_node
from omora.sdk.tree_build import content_tree
from omora.sdk.ui import Column, Text

ID = "a" * 16


def _node(**over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "id": ID,
        "chain": ID,
        "kind": "text",
        "order": 10,
        "layout": [],
        "settings": {},
        "bind": {},
        "on": {},
        "emit": {},
    }
    base.update(over)
    return base


def test_parse_reads_the_class_field() -> None:
    node = parse_node(_node(**{"class": "omora-card omora-wrap"}))

    assert node.class_ == "omora-card omora-wrap"


def test_class_must_be_safe_tokens() -> None:
    with pytest.raises(TreeError) as caught:
        parse_node(_node(**{"class": "omora-card; color: red"}))

    assert caught.value.code == "E-TREE-PAYLOAD"


def test_build_writes_class_tokens() -> None:
    root = content_tree(Column(cls(Text(text="x"), "omora-wrap")), name="ideas")
    text = root["layout"][0]

    assert text["class"] == "omora-wrap"
    assert "css" not in text


def test_cls_merges_and_rejects_bad_tokens() -> None:
    node = cls(cls(Text(text="x"), "omora-card"), "omora-wrap")

    assert cast(Any, node).class_tokens == "omora-card omora-wrap"
    with pytest.raises(ValueError, match="class token"):
        cls(Text(text="x"), "Bad Token")
