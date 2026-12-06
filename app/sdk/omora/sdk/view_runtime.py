"""作者侧的数据 / 更新入口：Data、For、data()、update()、refresh()。

这一层只做两件事：把 `item.title` 变成 `BoundValue`（交给 tree_build 写成 bind），
把作者的一次调用转给 `ui` 服务。真正的树、id、事件、推送都在服务里。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Protocol

from .ui import Collection, Node

UNSET = object()


@dataclass(frozen=True)
class Data:
    """一个数据源；名字就是线上 source，建议带视图前缀（`ideas.feed`）。"""

    name: str

    def __post_init__(self) -> None:
        if not isinstance(self.name, str) or self.name.strip() == "":
            raise ValueError("Data.name 必须是非空字符串")
        if any(char.isspace() for char in self.name):
            raise ValueError("Data.name 不能包含空白")


class _ViewService(Protocol):
    def data_update(
        self,
        source: str,
        *,
        items: Sequence[Mapping[str, Any]] | None = None,
        value: Any = UNSET,
        view: str | None = None,
    ) -> None: ...

    def update_node(self, node: Node, new: Node, *, view: str | None = None) -> None: ...

    def refresh_view(self, *, view: str | None = None) -> None: ...


class _ServiceRef:
    value: _ViewService | None = None


_SERVICE = _ServiceRef()


def configure(service: _ViewService) -> None:
    """由 ui 插件在 apply 时接上；同一个进程只有一个服务。"""
    _SERVICE.value = service


def _service() -> _ViewService:
    if _SERVICE.value is None:
        raise RuntimeError("视图服务还没接上：先装 ui 插件")
    return _SERVICE.value


def For(
    data: Data,
    *,
    item: Node,
    key: str = "id",
    select: str = "template",
) -> Collection:
    """按数据源展开一组条目；模板里的 `item.title` 会写成 bind。"""
    if not isinstance(data, Data):
        raise TypeError("For 的第一个参数必须是 Data")
    if not isinstance(item, Node):
        raise TypeError("For(item=...) 必须是 omora.sdk.ui.Node")
    return Collection(data.name, key, {"item": item}, select=select)


def data(
    source: Data,
    *,
    items: Sequence[Mapping[str, Any]] | None = None,
    value: Any = UNSET,
    view: str | None = None,
) -> None:
    """交一个数据源的新快照：items 与 value 二选一。"""
    if not isinstance(source, Data):
        raise TypeError("data 的第一个参数必须是 Data")
    if items is not None and value is not UNSET:
        raise ValueError("data 必须且只能有 items / value 之一")
    if items is None and value is UNSET:
        raise ValueError("data 必须且只能有 items / value 之一")
    rows: list[dict[str, Any]] | None = None
    if items is not None:
        rows = []
        for row in items:
            if not isinstance(row, Mapping):
                raise TypeError("data.items 的每一条都必须是映射")
            rows.append(dict(row))
    _service().data_update(source.name, items=rows, value=value, view=view)


def update(node: Node, new: Node, *, view: str | None = None) -> None:
    """把某个节点换成新子树；节点对象就是句柄。"""
    if not isinstance(node, Node):
        raise TypeError("update 的第一个参数必须是节点")
    if not isinstance(new, Node):
        raise TypeError("update 的第二个参数必须是节点")
    _service().update_node(node, new, view=view)


def refresh(*, view: str | None = None) -> None:
    """让当前视图按最新状态重新算一棵页树。"""
    _service().refresh_view(view=view)


__all__ = ["UNSET", "Data", "For", "configure", "data", "refresh", "update"]
