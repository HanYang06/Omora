"""给节点挂 bind：prop ← 集合条目字段（`item.title` / 裸 `title`）。

`item.title` 返回一个 `BoundValue`；`tree_build` 看到它就写进节点的 `bind`，
而不是 settings。集合模板靠它把条目字段投影到 settings——实例不保留 `bind`，
运行时按条目求值。
"""

from __future__ import annotations

from .ui import Node


class BoundValue(str):
    """一个绑定路径；是 str 的子类，所以 `Text(item.title)` 仍然过类型检查。"""

    path: str

    def __new__(cls, path: str) -> BoundValue:
        if not isinstance(path, str) or not path.startswith("item."):
            raise ValueError("绑定路径必须是 item.<字段>")
        if path == "item.":
            raise ValueError("绑定路径不能是空字段")
        value = str.__new__(cls, path)
        value.path = path
        return value


class _Item:
    """模板里的条目代理：`item.title` → `BoundValue("item.title")`。"""

    def __getattr__(self, name: str) -> BoundValue:
        if name.startswith("_"):
            raise AttributeError(name)
        return BoundValue(f"item.{name}")


item = _Item()


def bound[T: Node](node: T, **props: str) -> T:
    """返回同一个节点，挂上 prop → 条目路径的绑定；每一条都必须非空。"""
    if not props:
        raise ValueError("bound 至少要一条绑定")
    for name, path in props.items():
        if not isinstance(name, str) or name.strip() == "":
            raise ValueError("bind 的 prop 名必须是非空字符串")
        if not isinstance(path, str) or path.strip() == "":
            raise ValueError(f"bind.{name} 必须是非空字符串")
    merged = {**getattr(node, "bind_props", {}), **props}
    object.__setattr__(node, "bind_props", merged)
    return node


__all__ = ["BoundValue", "bound", "item"]
