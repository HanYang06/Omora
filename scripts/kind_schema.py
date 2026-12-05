"""从 Python 节点类生成 kind → settings 契约。

来源是 `omora.sdk.ui` / `omora.sdk.controls` 的 Node 子类：字段名就是 settings 的键，
类型注解就是值的 JSON 类型。生成三份东西，任何一份漂移都由 `--check` 拦下：

- `schema/tree/kinds.json`：机器可读契约；
- `app/sdk/omora/sdk/tree_kinds_generated.py`：Python 侧校验用；
- `app/ui-engine/src/contract/kinds_generated.ts`：TS 侧校验用。

    uv run python scripts/kind_schema.py            # 重写
    uv run python scripts/kind_schema.py --check    # 只校验（CI）
"""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import fields, is_dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))

from omora.sdk import controls, ui

ROOT = Path(__file__).resolve().parents[1]
JSON_OUT = ROOT / "schema" / "tree" / "kinds.json"
PY_OUT = ROOT / "app" / "sdk" / "omora" / "sdk" / "tree_kinds_generated.py"
TS_OUT = ROOT / "app" / "ui-engine" / "src" / "contract" / "kinds_generated.ts"

FORMAT = "omora.kind-settings/1"

PY_HEADER = '''"""生成物：V1 kind → settings 的 JSON 类型。不要手改。

来源：omora.sdk.ui / omora.sdk.controls 的 Node 子类；重新生成：
    uv run python scripts/kind_schema.py
"""

from __future__ import annotations

# kind → settings 名 → JSON 类型（string / boolean / integer / number / any）。
TREE_KIND_SETTINGS: dict[str, dict[str, str]] = {
'''

TS_HEADER = """// 生成物：V1 kind → settings 的 JSON 类型。不要手改。
// 来源：omora.sdk.ui / omora.sdk.controls 的 Node 子类；重新生成：
//   uv run python scripts/kind_schema.py

export type KindSettingType = "string" | "boolean" | "integer" | "number" | "any";

export const treeKindSettings: Record<string, Record<string, KindSettingType>> = {
"""

# Python 注解 → JSON 类型。认不出来的记 any：只查键、不查值。
_TYPE_MAP = {
    "str": "string",
    "bool": "boolean",
    "int": "integer",
    "float": "number",
}
_SKIP_FIELDS = {"children", "templates"}


def _props_of(cls: type) -> dict[str, str]:
    """一个节点类贡献的 settings：字段名 → JSON 类型。"""
    props: dict[str, str] = {}
    for field in fields(cls):
        if field.name in _SKIP_FIELDS:
            continue
        annotation = str(field.type)
        if "Handler" in annotation or "Callable" in annotation:
            continue
        base = annotation.replace(" | None", "").strip()
        props[field.name] = _TYPE_MAP.get(base, "any")
    return props


def _node_classes() -> list[type]:
    found: dict[int, type] = {}
    for module in (ui, controls):
        for value in vars(module).values():
            if not isinstance(value, type) or value is ui.Node:
                continue
            # Collection 的字段进的是节点的 collection 信封，不是 settings。
            if value is ui.Collection:
                continue
            if not issubclass(value, ui.Node) or not is_dataclass(value):
                continue
            found[id(value)] = value
    return [found[key] for key in sorted(found)]


def collect() -> dict[str, dict[str, str]]:
    """kind → settings 表；同一 kind 的多个类取并集，类型冲突降级成 any。"""
    kinds: dict[str, dict[str, str]] = {}
    for cls in _node_classes():
        kind = getattr(cls, "type", "")
        if not isinstance(kind, str) or kind.strip() == "":
            continue
        merged = kinds.setdefault(kind, {})
        for name, value in _props_of(cls).items():
            previous = merged.get(name)
            merged[name] = value if previous in (None, value) else "any"
    return {kind: dict(sorted(props.items())) for kind, props in sorted(kinds.items())}


def _json_text(kinds: dict[str, dict[str, str]]) -> str:
    document = {"format": FORMAT, "kinds": kinds}
    return json.dumps(document, ensure_ascii=False, indent=2, sort_keys=False) + "\n"


def _py_text(kinds: dict[str, dict[str, str]]) -> str:
    lines = [PY_HEADER]
    for kind, props in kinds.items():
        inner = ", ".join(f'"{name}": "{value}"' for name, value in props.items())
        lines.append(f'    "{kind}": {{{inner}}},\n')
    lines.append('}\n\n__all__ = ["TREE_KIND_SETTINGS"]\n')
    return "".join(lines)


def _ts_text(kinds: dict[str, dict[str, str]]) -> str:
    lines = [TS_HEADER]
    for kind, props in kinds.items():
        inner = ", ".join(f'"{name}": "{value}"' for name, value in props.items())
        lines.append(f'  "{kind}": {{{inner}}},\n')
    lines.append("};\n")
    return "".join(lines)


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="只校验生成物是不是最新")
    args = parser.parse_args(argv)
    kinds = collect()
    expected = {
        JSON_OUT: _json_text(kinds),
        PY_OUT: _py_text(kinds),
        TS_OUT: _ts_text(kinds),
    }
    if args.check:
        stale = [
            path.relative_to(ROOT).as_posix()
            for path, text in expected.items()
            if not path.exists() or path.read_text(encoding="utf-8") != text
        ]
        if stale:
            for name in stale:
                print(f"STALE {name}", file=sys.stderr)
            print("kind schema 过期，跑 uv run python scripts/kind_schema.py", file=sys.stderr)
            return 1
        print("PASS kind.schema")
        return 0
    for path, text in expected.items():
        _write(path, text)
        print(f"wrote {path.relative_to(ROOT).as_posix()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
