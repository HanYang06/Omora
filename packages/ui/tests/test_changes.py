"""data op 增量：旧列表 → 新列表的降级，以及“应用后必须等于新列表”的不变量。"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from itertools import permutations
from typing import Any

from omora._changes import changes_between


def _items(keys: Sequence[str]) -> list[dict[str, Any]]:
    return [{"id": key, "template": "item", "title": "条目 " + key} for key in keys]


def _apply(
    items: Sequence[Mapping[str, Any]],
    changes: Sequence[Mapping[str, Any]],
    key: str,
) -> list[dict[str, Any]]:
    """按 runtime 的语义把 changes 依次应用到旧列表（折叠端的等价实现）。"""
    working = [dict(item) for item in items]
    for change in changes:
        kind = change["kind"]
        target = change["key"]
        if kind == "remove":
            working = [item for item in working if item[key] != target]
        elif kind == "insert":
            at = min(int(change.get("at", len(working))), len(working))
            working.insert(at, {**dict(change["item"]), key: target})
        elif kind == "update":
            for index, item in enumerate(working):
                if item[key] == target:
                    working[index] = {**item, **dict(change["item"]), key: target}
        elif kind == "move":
            position = next(i for i, item in enumerate(working) if item[key] == target)
            moved = working.pop(position)
            working.insert(min(int(change["at"]), len(working)), moved)
        else:  # pragma: no cover - 形状由引擎契约钉住
            raise AssertionError(f"未知 kind: {kind}")
    return working


def test_identical_items_produce_an_empty_batch() -> None:
    """内容没变时仍然值得发一条空 changes：revision 要涨，客户端不重放旧值。"""
    old = _items(["a", "b"])

    assert changes_between(old, old, "id") == []


def test_one_changed_field_produces_one_update_with_the_whole_item() -> None:
    old = _items(["a", "b"])
    new = _items(["a", "b"])
    new[0]["title"] = "改了"

    assert changes_between(old, new, "id") == [
        {"kind": "update", "key": "a", "item": {**new[0]}},
    ]


def test_pinning_the_last_item_is_one_move_that_carries_no_item_body() -> None:
    """置顶是顺序变化，不是内容变化：只有一条 move，不重发条目。"""
    old = _items(["a", "b", "c"])

    changes = changes_between(old, [old[2], old[0], old[1]], "id")

    assert changes == [{"kind": "move", "key": "c", "at": 0}]


def test_head_insert_only_sends_the_new_item() -> None:
    old = _items(["a", "b"])
    fresh = {"id": "z", "template": "item", "title": "新"}

    assert changes_between(old, [fresh, *old], "id") == [
        {"kind": "insert", "key": "z", "at": 0, "item": fresh},
    ]


def test_removing_the_middle_only_sends_the_key() -> None:
    old = _items(["a", "b", "c"])

    assert changes_between(old, [old[0], old[2]], "id") == [{"kind": "remove", "key": "b"}]


def test_a_replaced_list_falls_back_to_full_items() -> None:
    """整页换血时增量比全量更大：返回 None，让调用方发全量。"""
    assert changes_between(_items(["a", "b"]), _items(["c", "d"]), "id") is None


def test_items_without_a_key_cannot_be_diffed() -> None:
    assert changes_between([{"title": "x"}], [{"title": "y"}], "id") is None


def test_non_object_items_cannot_be_diffed() -> None:
    assert changes_between(["旧"], ["新"], "id") is None


def test_duplicate_keys_cannot_be_diffed() -> None:
    assert changes_between(_items(["a", "a"]), _items(["a"]), "id") is None


def test_emptying_the_list_falls_back_to_full_items() -> None:
    assert changes_between(_items(["a"]), [], "id") is None


def test_applying_the_changes_always_reproduces_the_new_order() -> None:
    """不变量：对任意重排，增量终态必须等于新列表（折叠端与降级端同一份契约）。"""
    base = _items(["a", "b", "c", "d"])

    for order in permutations(base):
        changes = changes_between(base, list(order), "id")
        if changes is None:
            continue
        assert _apply(base, changes, "id") == list(order)
