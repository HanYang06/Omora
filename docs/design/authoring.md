# Authoring：插件怎么写页面

> 状态：**现状**（2026-12-05）。唯一的 authoring 面是 `omora.sdk.ui` 的 Page / Node +
> `PageHandle` + `Collection` / `data`，由 `omora.sdk.tree_build` 编译成 `dendro.tree/1`。
> 未接线的 `authoring/` / `src/sdk/` 已删（[ADR-0008](../decisions/0008-retire-scope-page.md)）。
> 相关：[components](../engine/components.md) · [collection](../engine/collection.md) · [runtime-semantics](../engine/runtime-semantics.md)

## 0. 一句话

页面是一个**函数**：读插件 state，返回一棵 Node 树。事件回调改 state，Ui 在事件回包里
重建、差分、发 ops。列表走 `Collection` + `PageHandle.data`，条目身份稳定、更新 O(k)。

## 1. 最小页面

```python
from omora.sdk import Context
from omora.sdk.ui import Button, Column, Page, Text


class Hello:
    name = "hello"

    def apply(self, ctx: Context) -> None:
        ui = ctx.resolve("ui")
        state = {"count": 0}

        def bump(_payload: dict[str, object]) -> None:
            state["count"] += 1

        def build() -> Page:
            return Page(
                content=Column(Text(f"点了 {state['count']} 次"), Button("再来", on_click=bump)),
                meta=f"{state['count']} 次",
            )

        ui.page(ctx, "hello", "你好", build)
```

- `ui.page(ctx, name, label, build)` 登记一页；页面出现在导航里，图标用 `icon=`。
- `build` 在每次 `tree` / `tree_event` 时被调用；回调只改 state，**不用**手动刷新。
- 事件回调收到一个 dict；用 `omora.sdk.events` 的 `Submit` / `Change` / `Recorded`
  标注形状，编辑器就有提示。

## 2. 两种更新方式

| 页面怎么登记                        | 内容变了怎么办             | 什么时候用                          |
| ----------------------------------- | -------------------------- | ----------------------------------- |
| `ui.page(..., build)`               | 改 state，事件回包自动重建 | 绝大多数页面（ideas 就是这样）      |
| `ui.page(...)` + `handle.set(page)` | handler 里重新交一棵树     | 一次性 / 外部驱动的页面（projects） |

```python
handle = ui.page(ctx, "projects", "项目")  # 没有 build：推送式
handle.set(Page(content=Empty("还没有项目。")))
```

- **build 页上 `set()` 传的树会被忽略**（第一次记一条 warning）：树只由 build 决定；
  它仍然触发一次推送，所以异步里也能"刷新"，但语义上请用 `refresh()`。
- 异步回调（服务推送、定时器）里要让 build 页重画，才需要 `handle.refresh()`；
  事件回调里它是 no-op，因为回包本来就会重建。
- 推送式页面里，`refresh()` 不会带来新树——要换内容就 `set()`。

## 3. 事件与载荷

- 事件是节点字段上的回调：`on_click` / `on_submit` / `on_change` / `on_query` …
  一个页面里同一个回调可以挂多个节点。
- handler 的 id 由构建期按 `节点 id + 事件名` 生成，插件不用自己编。
- 载荷形状（`omora.sdk.events`）：

| 来源                                          | 形状                                                  |
| --------------------------------------------- | ----------------------------------------------------- |
| `Input` / `Search` 回车                       | `Submit`：`{"value": str}`                            |
| `Switch` / `Checkbox` / `Select` / `Slider` … | `Change`：`{"value": object}`                         |
| 录完音 / 视频                                 | `Recorded`：`{"media", "mime", "seconds"[, "peaks"]}` |
| 集合条目的模板 handler                        | 额外带 `{"item": <条目 key>}`                         |

## 4. 列表：循环还是 collection

两种写法都合法，差别在**身份**：

- **Python 循环**（`List(*[Card(...) for item in items])`）：节点 id 由逻辑 key 派生，
  而 key 里含兄弟下标。往头部插一条，后面所有 id 都会变 → 整段重建。适合固定 / 很短的列表。
- **`Collection(source, key, templates)`**：条目运行时展开，实例 id = `<槽 id>#<key>`，
  同 key 跨更新稳定；改一条只碰一条。适合会增删 / 排序 / 有交互 / 可能变长的列表。

判断线：**列表会增删或排序、条目数可能超过十几条、条目自己有事件** → 用 collection。
只是三五个固定项 → 循环更直接。

```python
def card_template(open_item):
    return Card(
        bound(Text("", kind="title"), text="item.title"),
        on_click=open_item,
    )


Column(
    Collection("ideas.feed", "id", {"item": card_template(open_item)}),
)
```

模板里用 `bound(node, prop="item.字段")` 把条目字段投影进 settings；`item` 前缀可省。
模板 handler 共享，payload 里的 `item` 告诉你是哪一条。

## 5. 数据源

- `handle.data(source, items=[...])` 交一整份条目列表；`revision` 按 source 自增。
- SDK 会跟上一份快照按 key 对比，变化少时线上只发 `changes`（快照仍存全量，
  重连 / 整树不受影响）。插件不用自己算增量。
- 事件回调里交的数据搭这次事件的车回去；异步里交的单独推一帧 `ui.changed`。
- 标量走 `handle.data(source, value=...)`。
- 一个 source 只给一个 collection 用；命名用 `<插件>.<东西>`，别复用别人的。

## 6. 布局

节点的 `slot` 管"这一格"：自己在父里的位置（`size` / `align` / `span`）+ 内部怎么排
孩子（`flow` / `gap` / `justify` / `items` / `scroll`）。用 `placed()` 挂：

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
- 内联样式会覆盖 kind 的默认布局，只在需要时写。
- `scroll` 要有可算的高度 / 父容器才会真的滚，引擎不替页面算高度。

## 7. 样式

- 先用 kind 词表；不够再 `styled(node, "padding: 4px; color: var(--omora-muted)")`。
- `css` 只收声明块（≤ 4096 字符，拒绝花括号 / at-rule / `url()`），作用在该节点自己的元素。
- `css` 是结构字段：改了要重建整页，不进 `setProps`。

## 8. 测试

- 页面是纯函数：`build_page(...)` + `compose(...)` 直接断言 V1 节点，不需要浏览器。
- 事件：用 `Kernel` 装 `UiPlugin` + 插件，`ui.tree()` / `ui.tree_event(handler, payload)`
  看回包 ops。参考 `packages/ui/tests/` 与 `packages/ideas/tests/`。
- 列表类页面加复杂度断言：节点数不随条目数增长（`packages/ideas/tests/test_page_complexity.py`）。

## 9. 不要做

- 不手写 `dendro.tree/1` 节点（id / chain / order 由 `tree_build` 负责）。
- 不 import 内核；只用 `omora.sdk.*`。
- 不引 React / JSX / hooks；没有组件局部状态，也没有双向绑定。
- 不把业务逻辑写进页面构造：页面只读 state、发事件。
- dialog 有作者 API：`Dialog(*children, open=..., label=..., on_close=...)`（原生
  `<dialog>`，焦点与 Esc 交给平台）；popover / menu / tooltip 还没有（M3 剩余）。
