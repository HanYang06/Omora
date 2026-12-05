"""节点 css：只收声明块；Python 侧读入、构建与诊断码。"""

from __future__ import annotations

from typing import Any

import pytest

from omora.sdk.node_css import styled
from omora.sdk.tree import TreeError, parse_node
from omora.sdk.tree_build import build_page, compose
from omora.sdk.ui import Column, Page, Text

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


def test_parse_reads_the_css_field() -> None:
    node = parse_node(_node(css="color: red; padding: 4px"))

    assert node.css == "color: red; padding: 4px"


@pytest.mark.parametrize(
    "css",
    [
        "color: red; } body { color: blue",  # 逃逸作用域
        "color: red; &:hover { color: blue }",  # 伪类 / 嵌套
        "@import 'theme.css';",  # at-rule
        "background: url(https://example.com/a.png)",  # 外链
        "x" * 4097,  # 超长
    ],
)
def test_css_must_be_a_plain_declaration_block(css: str) -> None:
    with pytest.raises(TreeError) as caught:
        parse_node(_node(css=css))

    assert caught.value.code == "E-TREE-CSS"
    assert caught.value.path.endswith(".css")


def test_build_writes_css_and_collection_templates_keep_it() -> None:
    page = Page(content=Column(styled(Text(text="x"), "color: red")))
    built = build_page(name="p", title="t", route="/p", page=page, owner="ideas", nav=[])
    document = compose(built["base"], built["partials"])

    def find(node: dict[str, Any]) -> dict[str, Any] | None:
        if node["kind"] == "text":
            return node
        for child in node["layout"]:
            found = find(child)
            if found is not None:
                return found
        return None

    text = find(document["root"])
    assert text is not None
    assert text["css"] == "color: red"


@pytest.mark.parametrize(
    "css",
    [
        "",
        "  ",
        "color: red; }",
        "a { b: c }",
        "@media print { }",
        "background: url(a.png)",
        "x" * 4097,
    ],
)
def test_styled_rejects_syntax_the_schema_does_not_allow(css: str) -> None:
    with pytest.raises(ValueError, match="css"):
        styled(Text(text="x"), css)
