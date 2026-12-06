"""布局描述符：给节点挂上 slot（尺寸 / 对齐 / flow / gap / 滚动）。

不改节点形状，只在节点上挂一个 `slot_spec` 属性；`tree_build` 把它写进 V1 的
`slot`。和 `styled()` / `bound()` 一样，是 authoring 的糖。描述词只映射到 CSS，
不自研布局算法（见 ADR-0009）。
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from .ui import Node

ALIGNS = ("start", "center", "stretch")
FLOWS = ("row", "column", "row-wrap", "column-wrap")
JUSTIFIES = ("start", "center", "end", "between", "around")
ITEMS = ("start", "center", "end", "stretch", "baseline")
SCROLLS = ("x", "y", "both")


def _one_of(name: str, value: str | None, allowed: tuple[str, ...]) -> str | None:
    if value is not None and value not in allowed:
        raise ValueError(f"{name} 必须是 {allowed} 之一，拿到 {value!r}")
    return value


def placed[T: Node](  # noqa: PLR0913 —— 布局描述符的命名参数
    node: T,
    *,
    size: Mapping[str, str | int | float] | None = None,
    align: str | None = None,
    span: int | None = None,
    flow: str | None = None,
    gap: str | int | float | None = None,
    justify: str | None = None,
    items: str | None = None,
    scroll: str | None = None,
) -> T:
    """给节点挂布局描述符；同一个节点再调用会整体覆盖。"""
    if span is not None and span < 1:
        raise ValueError("span 必须 >= 1")
    slot: dict[str, Any] = {}
    if size is not None:
        slot["size"] = dict(size)
    if span is not None:
        slot["span"] = span
    if gap is not None:
        slot["gap"] = gap
    enums = {
        "align": _one_of("align", align, ALIGNS),
        "flow": _one_of("flow", flow, FLOWS),
        "justify": _one_of("justify", justify, JUSTIFIES),
        "items": _one_of("items", items, ITEMS),
        "scroll": _one_of("scroll", scroll, SCROLLS),
    }
    slot.update({name: value for name, value in enums.items() if value is not None})
    if slot:
        object.__setattr__(node, "slot_spec", slot)
    return node


__all__ = ["ALIGNS", "FLOWS", "ITEMS", "JUSTIFIES", "SCROLLS", "placed"]
