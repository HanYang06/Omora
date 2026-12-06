"""构建期视图输入：把每个 `ui.view` 的页树 + 数据快照写进 generated/static-tree.json。

    uv run python scripts/static_tree.py            # 重写产物
    uv run python scripts/static_tree.py --check    # 只校验是否最新（CI）

Vite 构建期用引擎 root 把页树拼成每页一份 `dendro.tree/1` 文档，放进 `dist/tree/`。
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "app"))

from boot import Config, build  # noqa: E402
from main import SYSTEM_PLUGINS  # noqa: E402
from omora.core.kernel import Kernel  # noqa: E402

OUT = ROOT / "app" / "ui-engine" / "src" / "generated" / "static-tree.json"


@contextmanager
def system_kernel() -> Iterator[Kernel]:
    """空数据跑一遍系统插件：临时 store，不落用户数据；退出时按逆序卸载。"""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        root = Path(tmp)
        config = Config(
            {
                "store": {"path": str(root / "omora.db")},
                "media": {"root": str(root / "media")},
            }
        )
        kernel = build(config, SYSTEM_PLUGINS)
        # manager 的视图在设备上报 / 重算时才登记；这里只让它登记，不改设备事实。
        if kernel.running("manager"):
            kernel.resolve("manager").sync_page()
        try:
            yield kernel
        finally:
            # Windows 上 SQLite 的文件句柄要先关，临时目录才删得掉。
            for name in reversed(kernel.names()):
                kernel.uninstall(name)


def collect(kernel: Kernel) -> dict[str, Any]:
    """每一个视图：`ui.view` 的页树 + 数据快照；返回整份构建输入。"""
    ui = kernel.resolve("ui")
    listing = ui.views()["views"]
    if not listing:
        raise LookupError("没有登记任何视图")
    views: list[dict[str, Any]] = []
    for entry in listing:
        name = str(entry["name"])
        payload = ui.view(name)
        view: dict[str, Any] = {
            "name": name,
            "title": str(entry["title"]),
            "route": "/" + name,
            "root": payload["root"],
        }
        if entry.get("icon") is not None:
            view["icon"] = entry["icon"]
        data = payload.get("data")
        if data:
            view["data"] = data
        views.append(view)
    return {"format": "omora.view.build/1", "default": views[0]["name"], "views": views}


def render_file(payload: dict[str, Any]) -> str:
    """构建输入 → 提交进仓库的 JSON：确定性缩进 + 结尾换行。"""
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="生成 V1 构建输入")
    parser.add_argument("--check", action="store_true", help="只校验产物是否最新，不写")
    args = parser.parse_args(argv)

    with system_kernel() as kernel:
        payload = collect(kernel)

    expected = render_file(payload)
    if args.check:
        actual = OUT.read_text(encoding="utf-8") if OUT.exists() else None
        if actual != expected:
            print("FAIL static-tree")
            print("  跑 uv run python scripts/static_tree.py 重新生成")
            return 1
        print("PASS static-tree")
        return 0

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(expected, encoding="utf-8", newline="\n")
    names = [view["name"] for view in payload["views"]]
    print(f"WROTE {len(names)} views: {', '.join(names)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
