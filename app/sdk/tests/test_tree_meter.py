"""复杂度计量的行为：只在 measuring() 内计数、阶段分开、嵌套互不影响。"""

from __future__ import annotations

from typing import Any

import pytest

from omora.sdk.tree_build import content_tree
from omora.sdk.tree_meter import bump, measuring
from omora.sdk.ui import Column, Text


def _built(count: int) -> dict[str, Any]:
    return content_tree(
        Column(*[Text(text=f"item-{index}") for index in range(count)]),
        name="feed",
    )


def _count(node: dict[str, Any]) -> int:
    return 1 + sum(_count(child) for child in node["layout"])


def test_bump_without_measuring_is_a_no_op() -> None:
    """产线默认零开销：不开计量时 bump 不抛错、不改变任何结果。"""
    bump("build")

    built = _built(2)

    assert built["kind"] == "column"


def test_build_count_equals_page_node_count() -> None:
    """每个页树节点恰好构建一次；计数器和树结构对得上才可信。"""
    with measuring() as meter:
        built = _built(3)

    assert meter.counts["build"] == _count(built)
    assert meter.counts["compose"] == 0


def test_nested_measuring_stays_out_of_the_outer_meter() -> None:
    """嵌套计量各自独立：外层不该把内层的节点算进来。"""
    with measuring() as single:
        _built(1)
    with measuring() as outer:
        _built(1)
        with measuring() as inner:
            _built(1)
        bump("build")

    assert inner.total == single.total
    assert outer.total == single.total + 1


def test_unknown_stage_is_rejected() -> None:
    """阶段名写错要当场报错，不要静默记到别处。"""
    with measuring() as meter, pytest.raises(ValueError, match="未知阶段"):
        meter.bump("buidl")
