"""给节点挂 SDK 产的 class token（样式契约）。

`cls(node, "omora-card")` 只补一个不参与 settings 的 `class_tokens` 属性，
`tree_build` 序列化时写进节点的 `class`。CSS 由词表 / SDK 提供，引擎只贴 class，
不接收声明块、不注入样式。
"""

from __future__ import annotations

import re

from .ui import Node

TOKEN = re.compile(r"^[a-z0-9_-]+$")


def cls[T: Node](node: T, *tokens: str) -> T:
    """返回同一个节点，挂上空格分隔的 class token；token 由 SDK / 词表命名。"""
    if not tokens:
        raise ValueError("cls 至少要一个 class token")
    current = getattr(node, "class_tokens", "")
    merged = current.split() if current else []
    for token in tokens:
        if not isinstance(token, str) or TOKEN.fullmatch(token) is None:
            raise ValueError(f"class token 只能是小写字母 / 数字 / _ / -: {token!r}")
        if token not in merged:
            merged.append(token)
    object.__setattr__(node, "class_tokens", " ".join(merged))
    return node


__all__ = ["TOKEN", "cls"]
