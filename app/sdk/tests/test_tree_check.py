"""V1 树检查：settings 契约与 bind 位置只出 warning。"""

from __future__ import annotations

from typing import Any

import pytest

from omora.sdk.tree_check import TreeWarning, check_tree


def node(kind: str, **over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "id": "1111111111111111",
        "chain": "1111111111111111",
        "kind": kind,
        "order": 10,
        "layout": [],
        "settings": {},
        "bind": {},
        "on": {},
        "emit": {},
    }
    base.update(over)
    return base


def document(root: dict[str, Any]) -> dict[str, Any]:
    return {"schema": "dendro.tree/1", "version": 1, "root": root, "pages": [], "data": {}}


def test_settings_keys_and_types_are_fine() -> None:
    root = node("text", settings={"text": "空", "kind": "muted"})

    assert check_tree(document(root)) == []


def test_misspelled_key_and_wrong_type_are_both_reported() -> None:
    root = node("text", settings={"text": 1, "toon": "muted"})

    assert check_tree(document(root)) == [
        TreeWarning(
            code="W-TREE-SETTING",
            path="root/settings/text",
            message='kind "text" 的 settings.text 要 string，拿到 integer',
        ),
        TreeWarning(
            code="W-TREE-SETTING",
            path="root/settings/toon",
            message='kind "text" 不认识 settings.toon',
        ),
    ]


def test_internal_kinds_are_not_checked_for_settings() -> None:
    root = node("page-link", settings={"whatever": 1})

    assert check_tree(document(root)) == []


def test_bind_outside_templates_is_reported() -> None:
    root = node("text", bind={"text": "item.title"})

    assert check_tree(document(root)) == [
        TreeWarning(
            code="W-TREE-BIND",
            path="root",
            message="bind 只在 collection.templates 里解析，这个节点的绑定不会生效",
        )
    ]


def test_template_bind_paths_must_reference_item_fields() -> None:
    template = node("text", bind={"text": "title"})
    root = node(
        "column",
        collection={"source": "ideas.feed", "key": "id", "templates": {"item": template}},
    )

    assert check_tree(document(root)) == [
        TreeWarning(
            code="W-TREE-BIND",
            path="root/collection/templates/item/bind/text",
            message="bind 路径必须是 item.<字段>",
        )
    ]


def test_template_bind_to_unknown_setting_is_reported() -> None:
    template = node("text", bind={"toon": "item.title"})
    root = node(
        "column",
        collection={"source": "ideas.feed", "key": "id", "templates": {"item": template}},
    )

    assert check_tree(document(root)) == [
        TreeWarning(
            code="W-TREE-SETTING",
            path="root/collection/templates/item/bind/toon",
            message='kind "text" 不认识要绑定的 settings.toon',
        )
    ]


@pytest.mark.parametrize(
    ("value", "described"),
    [
        (None, "null"),
        (True, "boolean"),
        (1.5, "number"),
        (["x"], "array"),
        ({"x": 1}, "object"),
    ],
)
def test_wrong_value_types_are_described(value: object, described: str) -> None:
    root = node("text", settings={"text": value})

    assert check_tree(document(root)) == [
        TreeWarning(
            code="W-TREE-SETTING",
            path="root/settings/text",
            message=f'kind "text" 的 settings.text 要 string，拿到 {described}',
        )
    ]


def test_number_settings_accept_int_and_float() -> None:
    root = node("slider", settings={"value": 1, "min": 0.5, "step": 1})

    assert check_tree(document(root)) == []


def test_boolean_is_not_an_integer() -> None:
    root = node("textarea", settings={"rows": True})

    assert check_tree(document(root)) == [
        TreeWarning(
            code="W-TREE-SETTING",
            path="root/settings/rows",
            message='kind "textarea" 的 settings.rows 要 integer，拿到 boolean',
        )
    ]


def test_a_document_without_a_node_root_is_ignored() -> None:
    assert check_tree({"root": "nope"}) == []
