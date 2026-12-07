"""构建期视图快照：把每个 `ui.view` 的页树 + 数据快照打到 stdout。

    uv run python scripts/static_tree.py

**这个脚本不写文件。** 写哪里归引擎的构建步骤（`app/ui-engine/scripts/snapshot-tree.mjs`）：
它把 stdout 落到引擎自己的 `.cache/static-tree.json`，再由 Vite 插件拼成 `dist/tree/`。
测试用的固定输入在 `app/ui-engine/tests/fixtures/static-tree.json`。
"""

from __future__ import annotations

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
    """构建输入 → 确定性 JSON：固定缩进 + 结尾换行。"""
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


def main() -> int:
    with system_kernel() as kernel:
        payload = collect(kernel)
    # 二进制写，避免 Windows 文本模式把 \n 翻成 \r\n。
    sys.stdout.buffer.write(render_file(payload).encode("utf-8"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
