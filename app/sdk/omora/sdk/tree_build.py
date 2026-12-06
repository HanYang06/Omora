"""authoring 编译器：把插件当前的 Page / Node 升成 `dendro.tree/1` 的一棵页树。

这是长期的 authoring 路径（见 docs/design/authoring.md 与 ADR-0008），不是临时桥：
插件用 `omora.sdk.ui` 的 Node 写页面，这一层只搬形状，不解释业务：

- id 由逻辑 key 经 blake2b 派生（16 位小写十六进制），同一次重建得到同一批 id；
- chain = 父 chain + '.' + id；根 chain 是引擎挂载前的相对值，引擎会重算；
- order 按兄弟下标 ×10（同级唯一且升序）；
- settings 是 Node 字段里「不是 children、不是 callable、不是 None」的那些；传了
  `register` 时，`on_*` callable 换成 handler id 写进 `on`；
- `BoundValue`（`item.title`）写进节点的 `bind`，不留在 settings。

root / 导航 / 页面容器都由引擎持有；这里只产一页的内容树。
"""

from __future__ import annotations

import hashlib
from collections.abc import Callable
from dataclasses import fields
from typing import Any

from .node_bind import BoundValue
from .tree_meter import bump
from .ui import Collection, Node

SCHEMA = "dendro.tree/1"

ORDER_STEP = 10

Register = Callable[[Callable[[dict[str, Any]], None], str, str], str]
NodeTag = Callable[[Node, str], None]


def tree_id(key: str) -> str:
    """逻辑 key → 稳定节点 id：16 位小写十六进制（schema 的 id 形状）。"""
    if not isinstance(key, str) or key.strip() == "":
        raise ValueError("tree key 必须是非空字符串")
    return hashlib.blake2b(key.encode("utf-8"), digest_size=8).hexdigest()


def _text(value: object, where: str) -> str:
    if not isinstance(value, str) or value.strip() == "":
        raise ValueError(f"{where} 必须是非空字符串")
    return value


def _chain(parent_chain: str, node_id: str) -> str:
    return f"{parent_chain}.{node_id}"


def _kind(node: Node) -> str:
    if not isinstance(node, Node):
        raise TypeError("页面内容必须是 omora.sdk.ui.Node")
    kind = node.type
    if not isinstance(kind, str) or kind.strip() == "":
        raise ValueError("Node.type 必须是非空字符串")
    return kind


def _node_record(  # noqa: PLR0913 —— 节点字段与 schema 一致
    *,
    node_id: str,
    chain: str,
    kind: str,
    order: int,
    layout: list[dict[str, Any]],
    title: str | None = None,
    settings: dict[str, Any] | None = None,
    slot: dict[str, Any] | None = None,
    bind: dict[str, str] | None = None,
    on: dict[str, str] | None = None,
    collection: dict[str, Any] | None = None,
    class_name: str | None = None,
) -> dict[str, Any]:
    """一个 `dendro.tree/1` 节点；字段与 schema 的 node 一一对应。"""
    bump("build")
    record: dict[str, Any] = {
        "id": node_id,
        "chain": chain,
        "kind": kind,
        "order": order,
        "layout": layout,
        "settings": {} if settings is None else settings,
        "bind": {} if bind is None else bind,
        "on": {} if on is None else on,
        "emit": {},
    }
    if title is not None:
        record["title"] = title
    if slot is not None:
        record["slot"] = slot
    if collection is not None:
        record["collection"] = collection
    if class_name is not None:
        record["class"] = class_name
    return record


def _collection_node(  # noqa: PLR0913 —— 节点字段与 schema 一致
    node: Collection,
    *,
    parent_chain: str,
    key: str,
    order: int,
    register: Register | None = None,
    tag: NodeTag | None = None,
) -> dict[str, Any]:
    """集合槽：模板各建一棵不挂载的子树（chain 挂在槽下面），条目由运行时展开。"""
    node_id = tree_id(key)
    chain = _chain(parent_chain, node_id)
    templates = {
        name: _ui_node(
            template,
            parent_chain=chain,
            key=f"{key}/template/{name}",
            order=ORDER_STEP,
            register=register,
            tag=tag,
        )
        for name, template in node.templates
    }
    if tag is not None:
        tag(node, node_id)
    return _node_record(
        node_id=node_id,
        chain=chain,
        kind=node.type,
        order=order,
        layout=[],
        collection={
            "source": node.source,
            "key": node.key,
            "select": node.select,
            "templates": templates,
        },
    )


def _ui_node(  # noqa: PLR0913 —— 节点字段与 schema 一致
    node: Node,
    *,
    parent_chain: str,
    key: str,
    order: int,
    register: Register | None = None,
    tag: NodeTag | None = None,
) -> dict[str, Any]:
    """legacy Node → V1 节点：children 进 layout，on_* 换成 handler id，其余进 settings。"""
    if isinstance(node, Collection):
        return _collection_node(
            node,
            parent_chain=parent_chain,
            key=key,
            order=order,
            register=register,
            tag=tag,
        )
    node_id = tree_id(key)
    chain = _chain(parent_chain, node_id)
    settings: dict[str, Any] = {}
    layout: list[dict[str, Any]] = []
    on: dict[str, str] = {}
    bind: dict[str, str] = {}
    for field in fields(node):
        value: Any = getattr(node, field.name)
        if field.name == "children":
            layout = [
                _ui_node(
                    child,
                    parent_chain=chain,
                    key=f"{key}/{index}",
                    order=(index + 1) * ORDER_STEP,
                    register=register,
                    tag=tag,
                )
                for index, child in enumerate(value)
            ]
        elif isinstance(value, BoundValue):
            bind[field.name] = value.path
        elif callable(value):
            if register is not None and field.name.startswith("on_"):
                event = field.name[3:]
                on[event] = register(value, node_id, event)
            continue
        elif value is not None:
            settings[field.name] = value
    if tag is not None:
        tag(node, node_id)
    return _node_record(
        node_id=node_id,
        chain=chain,
        kind=_kind(node),
        order=order,
        layout=layout,
        settings=settings,
        slot=getattr(node, "slot_spec", None),
        bind={**getattr(node, "bind_props", {}), **bind} or None,
        on=on,
        class_name=getattr(node, "class_tokens", None),
    )


def content_tree(
    content: Node,
    *,
    name: str,
    register: Register | None = None,
    tag: NodeTag | None = None,
) -> dict[str, Any]:
    """一页的内容树：根 chain 是引擎挂载前的相对值，引擎会重算。"""
    if not isinstance(content, Node):
        raise TypeError("view 必须返回 omora.sdk.ui.Node")
    _text(name, "view.name")
    parent_chain = tree_id(f"omora.view/{name}")
    return _ui_node(
        content,
        parent_chain=parent_chain,
        key=f"omora.view/{name}/root",
        order=ORDER_STEP,
        register=register,
        tag=tag,
    )


__all__ = ["ORDER_STEP", "SCHEMA", "content_tree", "tree_id"]
