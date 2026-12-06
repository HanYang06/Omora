# Authoring：插件怎么写页面

> 状态：**现状**（2026-12-07）。唯一的 authoring 面是 `omora.sdk.ui` 的 Node +
> `omora.sdk` 的 `Data / For / data / update / refresh`；`ui.add_view` 登记视图。
> 决策见 [ADR-0010](../decisions/0010-engine-owns-root.md)，协议见
> [view-protocol](../engine/view-protocol.md)。
> 相关：[components](../engine/components.md) · [collection](../engine/collection.md)

## 0. 一句话

页面是一个**函数**：读插件 state，返回一棵 Node 树。事件回调改 state，需要时调
`data / update / refresh`；引擎把一批更新落到 DOM。列表走 `Data + For`，条目身份稳定、
更新 O(k)。

## 1. 最小页面

```python
from omora.sdk import Context, refresh
from omora.sdk.ui import Button, Column, Text


class Hello:
    name = "hello"

    def apply(self, ctx: Context) -> None:
        ui = ctx.resolve("ui")
        state = {"count": 0}

        def bump(_payload: dict[str, object]) -> None:
            state["count"] += 1
            refresh(view="hello")

        def view() -> object:
            return Column(Text(f"点了 {state['count']} 次"), Button("再来", on_click=bump))

        ui.add_view(ctx, "hello", "你好", view, icon="hello")
```

- `ui.add_view(ctx, name, title, build, icon=...)` 登记视图；导航由引擎生成。
- `build` 在引擎要这一页时被调用；不持有页面 / root。
- 事件回调收到 dict；用 `omora.sdk.events` 的 `Submit / Change / Recorded` 标注形状。
- 回调里改 state 后，结构变了就 `refresh(view=...)`；只改数据就 `data(...)`。

## 2. 三个动词

| 动词                        | 什么时候用                         | 线上形状           |
| --------------------------- | ---------------------------------- | ------------------ |
| `data(feed, items=…)`      | 数据变了（最常用）                 | `data` update     |
| `update(node, new_node)`   | 某个节点 / 节点链变了              | `node` update     |
| `refresh(view=…)`          | 整页结构变了（模式 / 空态 / 标签行） | `tree` update     |

- 一次 handler 里的多次调用合成一批；异步调用直接推 `ui.changed`。
- `update` 拿**节点对象**当句柄：先在 `view()` 里建它并持有，再传进来；
  整页重建就用 `refresh`，不要拿旧节点。
- `refresh()` 默认当前视图；异步 / 非当前视图要写 `view="ideas"`。

## 3. 事件与载荷

- 事件是节点字段上的回调：`on_click / on_submit / on_change / on_query` …
- handler id 由构建期按 `节点 id + 事件名` 生成，插件不用自己编。
- 载荷形状：

| 来源                                          | 形状                                                  |
| --------------------------------------------- | ----------------------------------------------------- |
| `Input` / `Search` 回车                       | `Submit`：`{"value": str}`                            |
| `Switch` / `Checkbox` / `Select` / `Slider` … | `Change`：`{"value": object}`                         |
| 录完音 / 视频                                 | `Recorded`：`{"media", "mime", "seconds"[, "peaks"]}` |
| 集合条目的模板 handler                        | 额外带 `{"item": <条目 key>}`                         |

## 4. 列表：For + Data

```python
from omora.sdk import Data, For, data, item
from omora.sdk.ui import Card, Column, Row, Text

feed = Data("ideas.feed")


def view() -> object:
    return Column(
        For(feed, item=Card(item.title, meta=item.meta, on_click=open_item)),
    )


def refresh_items(records: list[object]) -> None:
    data(feed, items=[{"id": str(r.id), "title": r.title, "meta": r.meta} for r in records])
```

- `For(feed, item=...)` 展开条目；模板里的 `item.title` 自动写成 bind。
- `data(feed, items=[...])` 交全量条目；引擎按 key reconcile，只动变化的条目。
- 条目 key 默认 `id`，可用 `For(feed, key="...", item=...)` 改。
- 条目字段在模板里用 `item.<字段>`；不用 `bound / source / key / templates`。
- 数据源命名用 `<视图>.<东西>`（`ideas.feed`），异步推送按前缀找视图。

## 5. 节点更新

```python
title = Text("旧标题")


def view() -> object:
    return Column(title)


def rename(new_title: str) -> None:
    update(title, Text(new_title))
```

- `title` 必须是当前视图最近一次 `view()` 建出来的对象；页面重建后旧对象失效。
- 新节点可以是单个节点，也可以是一棵子树；引擎按 id 替换。
- 只想改文案 / 数据时优先 `data`，不要把整页 `refresh` 当默认。

## 6. 布局

节点的 `slot` 管"这一格"：自己在父里的位置（`size / align / span`）+ 内部怎么排孩子
（`flow / gap / justify / items / scroll`）。用 `placed()` 挂：

```python
from omora.sdk.node_layout import placed

placed(Row(*chips), flow="row-wrap", gap="var(--s2)")
```

| 描述符  | 值                                        | 落到                                |
| ------- | ----------------------------------------- | ----------------------------------- |
| flow    | row / column / row-wrap / column-wrap     | display:flex + 方向 + 换行          |
| gap     | 数字（px）/ CSS 长度                      | gap                                 |
| justify | start / center / end / between / around   | justify-content                     |
| items   | start / center / end / stretch / baseline | align-items                         |
| scroll  | x / y / both                              | overflow auto + 放开对应轴 min-size |

- 只映射 CSS，不自研布局算法；grid 模板还没做（等真实需求，见 ADR-0009）。
- `scroll` 要有可算的高度 / 父容器才会真的滚，引擎不替页面算高度。

## 7. 样式

- 先用 kind 词表；不够再 `styled(node, "padding: 4px; color: var(--omora-muted)")`。
- `css` 只收声明块（≤ 4096 字符，拒绝花括号 / at-rule / `url()`），作用在该节点自己的元素。
- `css` 是结构字段：改了要重建整页。

## 8. 测试

- 页面是纯函数：`ui.view(name)` 直接拿页树断言，不需要浏览器。
- 事件：`ui.event(handler, payload)` 看回包 `updates`；异步推 `ui.changed`。
- 参考 `packages/ui/tests/test_view_service.py`、`packages/ideas/tests/test_view_path.py`。
- 列表类页面加复杂度断言：节点数不随条目数增长（`packages/ideas/tests/test_page_complexity.py`）。

## 9. 不要做

- 不手写 `dendro.tree/1` 节点（id / chain / order 由 `tree_build` 负责）。
- 不 import 内核；只用 `omora.sdk.*`。
- 不引 React / JSX / hooks；没有组件局部状态，也没有双向绑定。
- 不把业务逻辑写进页面构造：页面只读 state、发事件。
- 不持有 root / 页面句柄；视图由 `add_view` 登记，导航归引擎。
- dialog 有作者 API：`Dialog(*children, open=..., label=..., on_close=...)`（原生
  `<dialog>`，焦点与 Esc 交给平台）；popover / menu / tooltip 还没有。
