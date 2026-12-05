"""data op 的增量降级：把新条目列表与上一份快照按 key 对比成 changes。

不变量：把产出的 changes 依次应用到旧列表，终态必须等于新列表。引擎侧按同一条
契约折叠（`app/ui-engine/src/engine/tree/collection.ts`），所以两边只能一起改。

没有上一份快照、条目缺 key、或变化太多（字节上不如整份重发）时返回 None，
调用方发全量 items 兜底。空列表 `[]` 表示“内容没变”，仍然是一条合法 change 批。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any


def _index(items: Sequence[object], field: str) -> dict[str, Mapping[str, Any]] | None:
    """按身份字段建有序索引；缺 key / key 重复时 None（这种数据只能发全量）。"""
    found: dict[str, Mapping[str, Any]] = {}
    for raw in items:
        if not isinstance(raw, Mapping):
            return None
        key = raw.get(field)
        if not isinstance(key, str) or key.strip() == "" or key in found:
            return None
        found[key] = raw
    return found


def _removals(old: Mapping[str, object], new: Mapping[str, object]) -> list[dict[str, Any]]:
    return [{"kind": "remove", "key": key} for key in old if key not in new]


def _insertions(
    old: Mapping[str, object],
    new: Mapping[str, Mapping[str, Any]],
    order: Sequence[str],
    simulated: list[str],
) -> list[dict[str, Any]]:
    """新 key 按目标下标插入；`at` 是在“已删掉旧 key”的列表上的位置。

    就地推进 `simulated`，下一步的 move 要用插入之后的顺序。
    """
    changes: list[dict[str, Any]] = []
    for index, key in enumerate(order):
        if key in old:
            continue
        changes.append({"kind": "insert", "key": key, "at": index, "item": dict(new[key])})
        simulated.insert(min(index, len(simulated)), key)
    return changes


def _updates(
    old: Mapping[str, Mapping[str, Any]],
    new: Mapping[str, Mapping[str, Any]],
    order: Sequence[str],
) -> list[dict[str, Any]]:
    return [
        {"kind": "update", "key": key, "item": dict(new[key])}
        for key in order
        if key in old and old[key] != new[key]
    ]


def _moves(
    order: Sequence[str],
    simulated: list[str],
) -> list[dict[str, Any]]:
    """按目标顺序把还不在位的 key 依次搬到自己的最终下标。

    模拟出的是真正会走的那串 move（remove 再 insert），所以终态一定等于新列表；
    末条置顶只需要一步，头部插入不需要任何 move。
    """
    changes: list[dict[str, Any]] = []
    for index, key in enumerate(order):
        if index < len(simulated) and simulated[index] == key:
            continue
        position = simulated.index(key)
        changes.append({"kind": "move", "key": key, "at": index})
        simulated.insert(index, simulated.pop(position))
    return changes


def changes_between(
    previous: Sequence[object],
    current: Sequence[object],
    key: str,
) -> list[dict[str, Any]] | None:
    """旧条目列表 → 新条目列表的增量；不值得发增量时 None。

    变化数不少于条目数时返回 None（一份 change 的字节与一份条目相当，发全量更省）。
    """
    old = _index(previous, key)
    new = _index(current, key)
    if old is None or new is None:
        return None
    order = list(new)
    simulated = [key for key in old if key in new]
    changes = (
        _removals(old, new)
        + _insertions(old, new, order, simulated)
        + _updates(old, new, order)
        + _moves(order, simulated)
    )
    if len(changes) >= len(order):
        return None
    return changes
