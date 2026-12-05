"""V1 树的 kind settings / bind 检查：只出 warning，不挡构建。

契约来自 `tree_kinds_generated.py`（由 `scripts/kind_schema.py` 从
`omora.sdk.ui` / `omora.sdk.controls` 的 Node 子类生成）。查三件事：

- settings 的键必须是这个 kind 声明过的（拼错会静默不显示，值得报出来）；
- settings 的值必须是对应的 JSON 类型（插件绕过类型注解时会错）；
- `bind` 只能出现在 `collection.templates` 里，路径必须是 `item.<字段>`
  （模板外的绑定运行时不解析）。

kind 不在表里（`app` / `page-link` / `dialog` / `virtual-list` 这类引擎内部节点）
就不查 settings，只查 bind 位置。
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from .tree_kinds_generated import TREE_KIND_SETTINGS

SETTING_CODE = "W-TREE-SETTING"
BIND_CODE = "W-TREE-BIND"


@dataclass(frozen=True)
class TreeWarning:
    """一条非致命诊断；path 是文档内 JSON 指针。"""

    code: str
    path: str
    message: str


def _type_ok(expected: str, value: object) -> bool:
    if expected == "any":
        return True
    if expected == "string":
        return isinstance(value, str)
    if expected == "boolean":
        return isinstance(value, bool)
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    return True


def _describe(value: object) -> str:  # noqa: PLR0911 —— 类型名分派，一条一返回更好读
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    return "object"


def _check_settings(
    node: Mapping[str, Any], path: str, kind: str, props: Mapping[str, str]
) -> list[TreeWarning]:
    found: list[TreeWarning] = []
    settings = node.get("settings")
    if isinstance(settings, Mapping):
        for name, value in settings.items():
            expected = props.get(str(name))
            if expected is None:
                found.append(
                    TreeWarning(
                        SETTING_CODE,
                        f"{path}/settings/{name}",
                        f'kind "{kind}" 不认识 settings.{name}',
                    )
                )
            elif not _type_ok(expected, value):
                found.append(
                    TreeWarning(
                        SETTING_CODE,
                        f"{path}/settings/{name}",
                        f'kind "{kind}" 的 settings.{name} 要 {expected}，拿到 {_describe(value)}',
                    )
                )
    bind = node.get("bind")
    if isinstance(bind, Mapping):
        found.extend(
            TreeWarning(
                SETTING_CODE,
                f"{path}/bind/{name}",
                f'kind "{kind}" 不认识要绑定的 settings.{name}',
            )
            for name in bind
            if str(name) not in props
        )
    return found


def _check_bind(node: Mapping[str, Any], path: str, in_template: bool) -> list[TreeWarning]:
    bind = node.get("bind")
    if not isinstance(bind, Mapping) or not bind:
        return []
    found: list[TreeWarning] = []
    if not in_template:
        found.append(
            TreeWarning(
                BIND_CODE, path, "bind 只在 collection.templates 里解析，这个节点的绑定不会生效"
            )
        )
    for name, value in bind.items():
        if not isinstance(value, str) or not value.startswith("item.") or value == "item.":
            found.append(
                TreeWarning(BIND_CODE, f"{path}/bind/{name}", "bind 路径必须是 item.<字段>")
            )
    return found


def _walk(node: object, path: str, in_template: bool, out: list[TreeWarning]) -> None:
    if not isinstance(node, Mapping):
        return
    kind = node.get("kind")
    props = TREE_KIND_SETTINGS.get(kind) if isinstance(kind, str) else None
    if props is not None:
        out.extend(_check_settings(node, path, str(kind), props))
    out.extend(_check_bind(node, path, in_template))
    layout = node.get("layout")
    if isinstance(layout, list):
        for index, child in enumerate(layout):
            _walk(child, f"{path}/layout[{index}]", in_template, out)
    collection = node.get("collection")
    if isinstance(collection, Mapping):
        templates = collection.get("templates")
        if isinstance(templates, Mapping):
            for name, template in templates.items():
                _walk(template, f"{path}/collection/templates/{name}", True, out)


def check_tree(document: Mapping[str, Any]) -> list[TreeWarning]:
    """检查一份 `dendro.tree/1` 文档；返回按路径排序的 warning。"""
    out: list[TreeWarning] = []
    _walk(document.get("root"), "root", False, out)
    return sorted(out, key=lambda warning: (warning.path, warning.code, warning.message))
