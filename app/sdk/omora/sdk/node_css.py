"""给节点挂 css 声明块。

`styled(node, "color: red; padding: 4px")` 只补一个不参与 settings 的 `css_text` 属性，
`tree_build` 序列化时写进节点的 `css`。允许的语法由 schema 收窄：只收声明块，
不收选择器 / 伪类 / at-rule / `url()`——渲染器据此把它安全地注入成一条作用域规则。
"""

from __future__ import annotations

from .ui import Node

MAX_CSS = 4096


def styled[T: Node](node: T, css: str) -> T:
    """返回同一个节点，挂上声明块；语法与长度在这里先挡一次，schema 仍是权威。"""
    if not isinstance(css, str) or css.strip() == "":
        raise ValueError("css 必须是非空字符串")
    if len(css) > MAX_CSS:
        raise ValueError(f"css 不能超过 {MAX_CSS} 字符")
    if any(char in css for char in "{}@"):
        raise ValueError("css 只收声明块：不允许花括号或 at-rule")
    if "url(" in css:
        raise ValueError("css 不允许 url()：本地优先，资源引用走节点字段")
    object.__setattr__(node, "css_text", css)
    return node


__all__ = ["MAX_CSS", "styled"]
