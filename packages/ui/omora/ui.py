"""ui：页面登记、V1 树构建与事件派发。

它不碰 socket，也不认识业务。插件把一页交给它，Ui 自己记页面列表与 active，
按页产出 `dendro.tree/1` 的 base + 局部树（导航 + 内容）；事件经稳定 handler id
派发，回包是“上一棵树 → 新树”的差分 ops。client 首帧 / 整页兜底走 `tree()`。

异步变化（set_page / refresh_page）在 active 页上推一帧 `ui.changed`：能差分就
推 ops，表达不了就推整树。`tree()` 仍是首帧 / 重连的全量入口。
"""

from __future__ import annotations

import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from omora.core.log import Log, NullLog
from omora.sdk import Context
from omora.sdk.realtime import emit
from omora.sdk.tree_build import NavEntry, build_page, compose, content_tree
from omora.sdk.tree_check import TreeWarning, check_tree
from omora.sdk.tree_diff import diff_documents, needs_full
from omora.sdk.tree_ops import UNSET, DataOp, op_wire, serialize_ops
from omora.sdk.ui import Node, Page
from omora.sdk.view_runtime import UNSET as VIEW_UNSET
from omora.sdk.view_runtime import configure

from ._changes import changes_between
from ._handle import PageHandle

Builder = Callable[[], Page]
ViewBuilder = Callable[[], Node]
Counter = Callable[[], int]

CHANGED_TOPIC = "ui.changed"


@dataclass(frozen=True)
class PageInfo:
    """页面登记信息；owner 是登记这一页的插件名。"""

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


class _Page:
    def __init__(  # noqa: PLR0913, PLR0917 —— 页面登记字段
        self,
        owner: str,
        label: str,
        build: Builder | None,
        count: Counter | None,
        icon: str | None,
        glyph: str | None = None,
    ) -> None:
        # owner 是登记这一页的插件名（ctx.name）。
        self.owner = owner
        self.label = label
        self.glyph = glyph
        # 三种：build 回调（拉取式）、插件 set 上来的树（推送式）、
        # rebuild 钩子（只在客户端明确要一页时重建，用来吸收插件装卸这类外部变化）。
        self.build = build
        self.tree: Page | None = None
        self.rebuild: Builder | None = None
        self.count = count
        self.icon = icon
        # 数据源快照：整树回退 / 重连时 base.data 要带回去，不能只靠之前的 data op。
        self.data: dict[str, Any] = {}
        # 每个 source 各涨各的 revision；客户端用它做幂等与过期判定。
        self.revisions: dict[str, int] = {}


def _find_collection_key(node: object, source: str) -> str | None:
    """按文档顺序找第一个消费 source 的集合节点，返回它的 key 字段。"""
    if not isinstance(node, Mapping):
        return None
    collection = node.get("collection")
    if isinstance(collection, Mapping) and collection.get("source") == source:
        key = collection.get("key")
        if isinstance(key, str) and key.strip() != "":
            return key
    layout = node.get("layout")
    if isinstance(layout, Sequence) and not isinstance(layout, (str, bytes)):
        for child in layout:
            found = _find_collection_key(child, source)
            if found is not None:
                return found
    return None


class Ui:
    def __init__(self, log: Log | None = None, ctx: Context | None = None) -> None:
        self._pages: dict[str, _Page] = {}
        self._views: dict[str, _View] = {}
        self._view_data: dict[str, dict[str, dict[str, Any]]] = {}
        self._active_view: str | None = None
        self._pending_updates: list[dict[str, Any]] = []
        self._log = log if log is not None else NullLog()
        self._ctx = ctx
        self._in_event = False
        self._pushing = False
        # 页面列表与 active 由 Ui 自己管：tree() 按它选页，导航回调改它。
        self._active: str | None = None
        self._tree_handlers: dict[str, Callable[[dict[str, Any]], None]] = {}
        # 上一代 handler 留一次宽限：组件卸载时提交带的 id 属于上一代，不能丢。
        self._previous_handlers: dict[str, Callable[[dict[str, Any]], None]] = {}
        # 新视图走独立的一套 handler：旧 tree 路径还在时，两代不能互相顶掉。
        self._view_handlers: dict[str, Callable[[dict[str, Any]], None]] = {}
        self._previous_view_handlers: dict[str, Callable[[dict[str, Any]], None]] = {}
        self._tree_document: dict[str, Any] | None = None
        self._tree_version = 0
        self._tree_seq = 0
        # 事件回调里交上来的 data op：跟进这次事件的 ops 一起回包，不单独推一帧。
        self._pending_data: list[DataOp] = []
        # 已经报过的树 warning：同一处只报一次，别让每次重建都刷日志。
        self._warned: set[tuple[str, str]] = set()
        # build 页上调用 set 的页面：每页只提醒一次。
        self._set_warned: set[str] = set()

    def page(  # noqa: PLR0913, PLR0917 —— 页面登记的声明式参数
        self,
        ctx: Context,
        name: str,
        label: str,
        build: Builder | None = None,
        count: Counter | None = None,
        icon: str | None = None,
        glyph: str | None = None,
    ) -> PageHandle:
        """登记一页；插件卸载时页面跟着消失。icon 是母页面图标栏用的名字。

        返回页面对象：想自己交树就用 `handle.set(Page(...))`；给了 build 回调的就还是拉取式。
        """
        if name in self._pages:
            raise ValueError(f"页面重复登记: {name}")
        self._pages[name] = _Page(ctx.name, label, build, count, icon, glyph)

        def remove() -> None:
            self._pages.pop(name, None)
            if self._active == name:
                self._active = None
                self._push()

        ctx.effect(remove)
        return PageHandle(self, name)

    def add_view(
        self,
        ctx: Context,
        name: str,
        title: str,
        build: ViewBuilder,
        icon: str | None = None,
    ) -> None:
        """登记一个视图；插件卸载时视图跟着消失。

        视图只回答“这一页长什么样”：`build()` 现算一棵节点树，导航由引擎按
        `views()` 生成，插件不持有 root / page 对象。
        """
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
        handlers: dict[str, Callable[[dict[str, Any]], None]] = {}
        root = self._record_tree(content, name, handlers)
        self._previous_view_handlers = self._view_handlers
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
            callback = self._previous_view_handlers.get(handler)
            late = callback is not None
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

    def set_page(self, name: str, page: Page) -> None:
        """插件交来一页当前的树；active 页立即推一帧 `ui.changed`。

        页面是用 build 回调登记时，树由 build 决定：这里传的 page 会被忽略，只触发
        一次推送（异步里让 build 页重画请用 `refresh_page`）。第一次忽略记一条
        warning，免得作者以为交上去的树生效了。
        """
        entry = self._entry(name)
        if entry.build is not None and name not in self._set_warned:
            self._set_warned.add(name)
            self._log.warning("ui.page.set-ignored", page=name)
        entry.tree = page
        if self._active is None or name == self._active:
            self._push()

    def refresh_page(self, name: str) -> None:
        """让 active 页按最新状态重建，并推一帧 `ui.changed`。

        事件回调里不需要它：回包本来就会重建；异步（服务回调）里才用它。
        """
        self._entry(name)
        if self._active is None or name == self._active:
            self._push()

    def push_data(
        self,
        name: str,
        source: str,
        *,
        value: Any = UNSET,
        items: Sequence[Mapping[str, Any]] | None = None,
    ) -> None:
        """交一个数据源的新值；active 页立即推一帧 data op。

        revision 由这个 source 自己涨，值没变也涨（客户端按 revision 幂等）。
        客户端不在看这一页、或这次调用发生在事件回调里，就只记快照：
        数据随下一次整树 / 本次事件回包带过去，不单独推帧。
        """
        entry = self._entry(name)
        if items is not None and value is not UNSET:
            raise ValueError("data 必须且只能有 value / items 之一")
        revision = entry.revisions.get(source, 0) + 1
        op: DataOp
        if items is None:
            op = DataOp(source=source, revision=revision, value=value)
            entry.data[source] = {"revision": revision, "value": op.value}
        else:
            full = DataOp(source=source, revision=revision, items=items)
            changes = self._changes_for(entry, source, list(full.items or ()))
            op = (
                full
                if changes is None
                else DataOp(source=source, revision=revision, changes=changes)
            )
            # 快照始终存全量：整树 / 重连只带快照，增量只是线上省字节。
            entry.data[source] = {"revision": revision, "items": list(full.items or ())}
        entry.revisions[source] = revision
        if self._active is not None and name != self._active:
            return
        if self._in_event or self._pushing:
            self._pending_data.append(op)
            return
        self._emit_data(name, op)

    def _emit_data(self, name: str, op: DataOp) -> None:
        """把一条 data op 作为独立一帧推出去；文档版本涨 1。"""
        if self._ctx is None or self._tree_document is None:
            return
        self._tree_document.setdefault("data", {})[op.source] = self._entry(name).data[op.source]
        base = self._tree_version
        self._tree_version = base + 1
        self._tree_seq += 1
        emit(
            self._ctx,
            CHANGED_TOPIC,
            serialize_ops([op], document=self._tree_version, base=base, seq=self._tree_seq),
        )

    def _changes_for(
        self, entry: _Page, source: str, items: Sequence[Mapping[str, Any]]
    ) -> list[dict[str, Any]] | None:
        """上一份快照 → 新条目列表的增量；没有快照 / 没有 key 时返回 None 发全量。"""
        previous = entry.data.get(source)
        if not isinstance(previous, Mapping):
            return None
        old = previous.get("items")
        if not isinstance(old, list):
            return None
        key = self._collection_key(source)
        if key is None:
            return None
        return changes_between(old, items, key)

    def _collection_key(self, source: str) -> str | None:
        """当前文档里消费这个 source 的集合声明的身份字段；没有就 None。"""
        document = self._tree_document
        if document is None:
            return None
        return _find_collection_key(document.get("root"), source)

    def bind_rebuild(self, name: str, builder: Builder) -> None:
        self._entry(name).rebuild = builder

    def pages(self) -> tuple[PageInfo, ...]:
        """按登记顺序列出页面（构建期工具与调试用；不进 wire）。"""
        return tuple(
            PageInfo(name, entry.label, entry.owner, entry.icon)
            for name, entry in self._pages.items()
        )

    @property
    def active_page(self) -> str | None:
        """当前活动页的登记名；还没有选中时 None。"""
        return self._active

    @property
    def current_document(self) -> dict[str, Any] | None:
        """最近一次 tree() / tree_event 组合出的完整文档（只读，测试与工具用）。"""
        return self._tree_document

    def page_tree(self, name: str) -> Page:
        """这一页当前的节点树（build / rebuild 钩子 / 插件交上来的树）；构建期工具用。"""
        self._rebuild(name)
        return self._page_body(name, self._entry(name))

    def tree(self, page: str | None = None) -> dict[str, Any]:
        """当前页的 V1 树构建输入（base + 局部树）；V1 主路径的迁移桥，构建期同款。

        事件 callable 经 register 换成稳定 handler id；TS 侧 compose 后挂载。
        这里保存 compose 后的文档，作为下一次 tree_event 差分的基准。
        """
        built, document = self._build_tree(page, with_data=True)
        self._tree_document = document
        self._tree_version = int(document.get("version", 1))
        self._tree_seq = 0
        return {"kind": "tree", **built}

    def tree_event(self, handler: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        """派发 handler，并把“上一棵树 → 新树”的差异作为 ops 交回去。"""
        callback = self._tree_handlers.get(handler)
        late = False
        if callback is None:
            callback = self._previous_handlers.get(handler)
            late = callback is not None
        if callback is None:
            self._log.warning("tree.event.unknown", handler=handler)
            raise LookupError(f"未知 handler: {handler}")
        if late:
            self._log.info("tree.event.stale", handler=handler, page=self._active)
        if self._tree_document is None:
            raise RuntimeError("tree 还没挂载")
        self._in_event = True
        try:
            callback({} if payload is None else payload)
        finally:
            self._in_event = False
        before = self._tree_document
        base = self._tree_version
        built, after = self._build_tree(None)
        data_ops = [op_wire(op) for op in self._pending_data]
        self._pending_data = []
        if needs_full(before, after):
            # 差分表达不了的变化回退整树：直接用这次重建的树，别再 build 一代——
            # 多 build 一次会把上一代 handler 的宽限提前用掉。
            # 数据已经在 after.data 里，整树就是最新快照，不再补 data op。
            self._tree_document = after
            self._tree_version = int(after.get("version", 1))
            self._tree_seq = 0
            return {"kind": "tree", **self._with_data(built)}
        ops = diff_documents(before, after)
        ops.extend(data_ops)
        self._tree_document = after
        self._tree_version = base + 1
        self._tree_seq += 1
        return {
            "kind": "ops",
            "document": self._tree_version,
            "base": base,
            "seq": self._tree_seq,
            "ops": ops,
        }

    def _build_tree(
        self, page: str | None, *, with_data: bool = False
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """组装一页的 base + 局部树，并 compose 成可对比的完整文档。

        数据不进每次事件的构造：列表条目是数据，不是页面节点，整树才需要带着它。
        """
        name = self._resolve(page)
        started = time.perf_counter()
        entry = self._entry(name)
        self._rebuild(name)
        self._active = name
        handlers: dict[str, Callable[[dict[str, Any]], None]] = {}

        def register(callback: Callable[[dict[str, Any]], None], node_id: str, event: str) -> str:
            handler = f"tree:{node_id}:{event}"
            handlers[handler] = callback
            return handler

        pages = self.pages()
        nav = [
            NavEntry(
                name=info.name,
                title=info.label,
                icon=info.icon,
                on_click=self._navigate(info.name),
            )
            for info in pages
        ]
        built = build_page(
            name=name,
            title=entry.label,
            route=f"/{name}",
            page=self._page_body(name, entry),
            owner=entry.owner,
            nav=nav,
            register=register,
        )
        self._previous_handlers = self._tree_handlers
        self._tree_handlers = handlers
        self._log.debug(
            "ui.tree",
            page=name,
            ms=(time.perf_counter() - started) * 1000,
        )
        document = compose(built["base"], built["partials"])
        self._report_warnings(check_tree(document))
        # 本地文档始终指向页面数据快照；wire 上只有整树带 data，事件只带 ops。
        document["data"] = entry.data
        if with_data:
            built["base"]["data"] = entry.data
        return built, document

    def _report_warnings(self, warnings: list[TreeWarning]) -> None:
        """树检查的 warning 只报一次：同一 (code, path) 不重复刷。"""
        for warning in warnings:
            key = (warning.code, warning.path)
            if key in self._warned:
                continue
            self._warned.add(key)
            self._log.warning(
                "ui.tree.warn", code=warning.code, path=warning.path, message=warning.message
            )

    def _with_data(self, built: dict[str, Any]) -> dict[str, Any]:
        """整树回退时把页面数据快照塞进 base（引用，不深拷）。"""
        built["base"]["data"] = self._entry(str(self._active)).data
        return built

    def _resolve(self, page: str | None) -> str:
        """显式页 → 校验；否则 active（还登记着）→ 第一页。"""
        if page is not None:
            self._entry(page)
            return page
        if self._active is not None and self._active in self._pages:
            return self._active
        if not self._pages:
            raise LookupError("没有登记任何页面")
        return next(iter(self._pages))

    def _navigate(self, target: str) -> Callable[[dict[str, Any]], None]:
        """导航条目点了把当前页切成它；重建后的树由下一次 tree_event 交回去。"""

        def navigate(_payload: dict[str, Any]) -> None:
            self._active = target

        return navigate

    def _entry(self, page: str) -> _Page:
        entry = self._pages.get(page)
        if entry is None:
            raise LookupError(f"未知页面: {page}")
        return entry

    def _rebuild(self, name: str) -> None:
        entry = self._entry(name)
        if entry.rebuild is not None:
            entry.tree = entry.rebuild()

    def _page_body(self, name: str, entry: _Page) -> Page:
        """这一页现在长什么样：build 回调（拉取）或插件交上来的树（推送）。"""
        if entry.build is not None:
            return entry.build()
        if entry.tree is not None:
            return entry.tree
        raise LookupError(f"页面还没交树: {name}")

    def _push(self) -> None:
        """active 页的异步变化：能差分推 ops，表达不了推整树。"""
        if self._ctx is None or self._tree_document is None:
            return
        if self._in_event or self._pushing:
            return
        self._pushing = True
        try:
            before = self._tree_document
            base = self._tree_version
            built, after = self._build_tree(None)
            if needs_full(before, after):
                self._tree_document = after
                self._tree_version = int(after.get("version", 1))
                self._tree_seq = 0
                self._pending_data = []
                payload: dict[str, Any] = {"kind": "tree", **self._with_data(built)}
            else:
                ops = diff_documents(before, after)
                ops.extend(op_wire(op) for op in self._pending_data)
                self._pending_data = []
                self._tree_document = after
                self._tree_version = base + 1
                self._tree_seq += 1
                payload = {
                    "kind": "ops",
                    "document": self._tree_version,
                    "base": base,
                    "seq": self._tree_seq,
                    "ops": ops,
                }
            emit(self._ctx, CHANGED_TOPIC, payload)
        finally:
            self._pushing = False


class UiPlugin:
    name = "ui"

    def apply(self, ctx: Context) -> None:
        service = Ui(ctx.log, ctx)
        ctx.provide("ui", service)
        configure(service)


__all__ = ["CHANGED_TOPIC", "PageHandle", "PageInfo", "Ui", "UiPlugin"]
