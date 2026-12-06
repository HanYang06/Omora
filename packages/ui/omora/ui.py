"""ui：视图登记、页树构建、事件派发与更新批。

插件只登记视图（`add_view`）并交一棵页树；root、导航、位置、diff 都在引擎。
事件回调里调用的 data / update / refresh 合成一批 `updates` 回给引擎；异步调用
直接推一帧 `ui.changed`。这里不持有 root，也不发 ops。
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from omora.core.log import Log, NullLog
from omora.sdk import Context
from omora.sdk.realtime import emit
from omora.sdk.tree_build import content_tree
from omora.sdk.tree_check import TreeWarning, check_tree
from omora.sdk.ui import Node, Page
from omora.sdk.view_runtime import UNSET as VIEW_UNSET
from omora.sdk.view_runtime import configure

ViewBuilder = Callable[[], Page | Node]

CHANGED_TOPIC = "ui.changed"


@dataclass(frozen=True)
class PageInfo:
    """构建期用的视图信息；运行时不进 wire。"""

    name: str
    label: str
    owner: str
    icon: str | None


@dataclass(frozen=True)
class _View:
    """一个视图：导航上的一条，内容由插件自己的 `build()` 现算。"""

    owner: str
    title: str
    icon: str | None
    build: ViewBuilder


class Ui:
    def __init__(self, log: Log | None = None, ctx: Context | None = None) -> None:
        self._views: dict[str, _View] = {}
        self._view_data: dict[str, dict[str, dict[str, Any]]] = {}
        self._active_view: str | None = None
        self._pending_updates: list[dict[str, Any]] = []
        self._in_event = False
        self._log = log if log is not None else NullLog()
        self._ctx = ctx
        self._view_handlers: dict[str, Callable[[dict[str, Any]], None]] = {}
        # 组件卸载时交回的是上一代 id，可能连着重建过几次：留最近三代。
        self._view_handler_history: list[dict[str, Callable[[dict[str, Any]], None]]] = []
        # 同一处 tree warning 只报一次，别让每次重建都刷日志。
        self._warned: set[tuple[str, str]] = set()

    def add_view(
        self,
        ctx: Context,
        name: str,
        title: str,
        build: ViewBuilder,
        icon: str | None = None,
    ) -> None:
        """登记一个视图；插件卸载时视图跟着消失。"""
        if not isinstance(name, str) or name.strip() == "":
            raise ValueError("view.name 必须是非空字符串")
        if not isinstance(title, str) or title.strip() == "":
            raise ValueError(f"view.{name}.title 必须是非空字符串")
        if icon is not None and (not isinstance(icon, str) or icon.strip() == ""):
            raise ValueError(f"view.{name}.icon 必须是非空字符串")
        if not callable(build):
            raise TypeError("view.build 必须可调用")
        if name in self._views:
            raise ValueError(f"视图重复登记: {name}")
        self._views[name] = _View(ctx.name, title, icon, build)

        def remove() -> None:
            self._views.pop(name, None)
            self._view_data.pop(name, None)
            if self._active_view == name:
                self._active_view = None

        ctx.effect(remove)

    def views(self) -> dict[str, Any]:
        """导航用的视图列表；保持登记顺序。"""
        return {
            "kind": "views",
            "views": [
                {
                    "name": name,
                    "title": entry.title,
                    **({"icon": entry.icon} if entry.icon is not None else {}),
                }
                for name, entry in self._views.items()
            ],
        }

    def view(self, name: str) -> dict[str, Any]:
        """现算一个视图的页树；handler 按稳定 id 登记，给下一次 event 用。"""
        entry = self._views.get(name)
        if entry is None:
            raise LookupError(f"未知视图: {name}")
        content = entry.build()
        if isinstance(content, Page):
            content = content.content
        if not isinstance(content, Node):
            raise TypeError("view.build() 必须返回 Node 或 Page")
        handlers: dict[str, Callable[[dict[str, Any]], None]] = {}
        root = self._record_tree(content, name, handlers)
        self._report_warnings(check_tree({"root": root}))
        if self._view_handlers:
            self._view_handler_history.append(self._view_handlers)
            del self._view_handler_history[:-3]
        self._view_handlers = handlers
        self._active_view = name
        self._log.debug("ui.view", view=name)
        payload: dict[str, Any] = {"kind": "tree", "root": root}
        data = self._view_data.get(name)
        if data:
            payload["data"] = data
        return payload

    def event(self, handler: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        """派发一个 handler，把这次回调里交的更新合成一批。"""
        callback = self._view_handlers.get(handler)
        late = False
        if callback is None:
            for older in reversed(self._view_handler_history):
                callback = older.get(handler)
                if callback is not None:
                    late = True
                    break
        if callback is None:
            self._log.warning("ui.view.event.unknown", handler=handler)
            raise LookupError(f"未知 handler: {handler}")
        if late:
            self._log.info("ui.view.event.stale", handler=handler, view=self._active_view)
        self._pending_updates = []
        self._in_event = True
        try:
            callback({} if payload is None else payload)
        finally:
            self._in_event = False
        updates = self._pending_updates
        self._pending_updates = []
        return {
            "kind": "updates",
            "view": self._active_view or "",
            "updates": updates,
        }

    def enqueue_update(self, update: dict[str, Any], *, view: str) -> None:
        """事件里交的更新进当前批；事件外交的立即推 `ui.changed`。"""
        if self._in_event:
            self._pending_updates.append(update)
            return
        self.push_updates(view, [update])

    def push_updates(self, view: str, updates: list[dict[str, Any]]) -> None:
        """异步变化：一帧 `ui.changed`；没有连接（net 没装）就丢掉。"""
        if self._ctx is None:
            return
        emit(self._ctx, CHANGED_TOPIC, {"kind": "updates", "view": view, "updates": updates})

    def view_for_source(self, source: str) -> str:
        """数据源 → 视图：优先用 `ideas.feed` 的前缀，其次当前视图。"""
        prefix = source.split(".", 1)[0]
        if prefix in self._views:
            return prefix
        if self._active_view in self._views:
            return self._active_view
        raise LookupError(f"找不到数据源对应的视图: {source}")

    def data_update(
        self,
        source: str,
        *,
        items: Sequence[Mapping[str, Any]] | None = None,
        value: Any = VIEW_UNSET,
        view: str | None = None,
    ) -> None:
        """SDK `data()` 的落点：存快照，交一条 data 更新。"""
        if items is not None and value is not VIEW_UNSET:
            raise ValueError("data 必须且只能有 items / value 之一")
        if items is None and value is VIEW_UNSET:
            raise ValueError("data 必须且只能有 items / value 之一")
        target = view or self.view_for_source(source)
        if target not in self._views:
            raise LookupError(f"未知视图: {target}")
        snapshot: dict[str, Any] = (
            {"items": [dict(row) for row in items]} if items is not None else {"value": value}
        )
        self._view_data.setdefault(target, {})[source] = snapshot
        self.enqueue_update({"kind": "data", "source": source, **snapshot}, view=target)

    def update_node(self, node: Node, new: Node, *, view: str | None = None) -> None:
        """SDK `update()` 的落点：节点对象 → 本地 id，换一棵子树。"""
        node_id = getattr(node, "_view_node_id", None)
        target = view or getattr(node, "_view_name", None) or self._active_view
        if not isinstance(node_id, str) or not node_id:
            raise ValueError("这个节点不属于当前视图：先在 view() 里建它")
        if target is None or target not in self._views:
            raise LookupError("找不到节点所属的视图")
        content = new.content if isinstance(new, Page) else new
        root = self._record_tree(content, target, self._view_handlers)
        self.enqueue_update({"kind": "node", "id": node_id, "root": root}, view=target)

    def refresh_view(self, *, view: str | None = None) -> None:
        """SDK `refresh()` 的落点：重算整页树，交一条 tree 更新。"""
        target = view or self._active_view
        if target is None or target not in self._views:
            raise LookupError("找不到要刷新的视图")
        if self._active_view != target:
            # 引擎没在看这一页：下一次 ui.view 会现算，不推一帧没人听的树。
            return
        payload = self.view(target)
        update: dict[str, Any] = {"kind": "tree", "root": payload["root"]}
        data = payload.get("data")
        if data:
            update["data"] = data
        self.enqueue_update(update, view=target)

    def _report_warnings(self, warnings: list[TreeWarning]) -> None:
        """树检查的 warning 只报一次：同一 (code, path) 不重复刷。"""
        for warning in warnings:
            key = (warning.code, warning.path)
            if key in self._warned:
                continue
            self._warned.add(key)
            self._log.warning(
                "ui.view.warn", code=warning.code, path=warning.path, message=warning.message
            )

    def _record_tree(
        self,
        content: Node,
        name: str,
        handlers: dict[str, Callable[[dict[str, Any]], None]],
    ) -> dict[str, Any]:
        """Content Node → V1 节点，并把 handler 登记进给定的表。"""

        def register(callback: Callable[[dict[str, Any]], None], node_id: str, event: str) -> str:
            handler = f"tree:{node_id}:{event}"
            handlers[handler] = callback
            return handler

        return content_tree(
            content,
            name=name,
            register=register,
            tag=self._tag_view(name),
        )

    def _tag_view(self, view: str) -> Callable[[Node, str], None]:
        """把节点对象和它在本视图里的 id 绑上：`ui.update(node, ...)` 靠它找目标。"""

        def tag(node: Node, node_id: str) -> None:
            object.__setattr__(node, "_view_node_id", node_id)
            object.__setattr__(node, "_view_name", view)

        return tag

    def pages(self) -> tuple[PageInfo, ...]:
        """按登记顺序列出视图（构建期工具用）。"""
        return tuple(
            PageInfo(name, entry.title, entry.owner, entry.icon)
            for name, entry in self._views.items()
        )

    def page_tree(self, name: str) -> Page:
        """构建期用：取视图的 authoring 树，包成旧构建产物要的 Page。"""
        entry = self._views.get(name)
        if entry is None:
            raise LookupError(f"未知视图: {name}")
        content = entry.build()
        return content if isinstance(content, Page) else Page(content=content)

    @property
    def active_view(self) -> str | None:
        """当前视图的名字；还没打开任何视图时 None。"""
        return self._active_view


class UiPlugin:
    name = "ui"

    def apply(self, ctx: Context) -> None:
        service = Ui(ctx.log, ctx)
        ctx.provide("ui", service)
        configure(service)


__all__ = ["CHANGED_TOPIC", "PageInfo", "Ui", "UiPlugin"]
