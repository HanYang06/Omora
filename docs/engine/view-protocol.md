# 视图协议：root 归引擎，插件交页树

> 状态：**现状**（2026-12-07）。`dendro.tree/1` 仍是唯一节点格式；线上不再有
> base / partials / ops / version。决策见 [ADR-0010](../decisions/0010-engine-owns-root.md)。
> 相关：[authoring](../design/authoring.md) · [wire](wire.md) · [tree-runtime](tree-runtime.md)

## 0. 一句话

引擎持有 root；插件登记视图、交页树、报数据；事件只回“批更新”。位置、diff、DOM
都在引擎这一侧。

## 1. 三方

| 角色     | 持有                                   | 不做什么                     |
| -------- | -------------------------------------- | ---------------------------- |
| 引擎     | root、导航、页面容器、当前视图、DOM     | 不认识业务、不产文案 / 数据  |
| 宿主     | 连接、媒体、设备、样式表、窗口          | 不组织树                     |
| 插件     | 自己的 state、页树、数据快照            | 不持有 root / 页面句柄       |

插件只实现 `build()`；宿主的 `ui` 服务登记它。导航来自 `ui.views`，引擎自己画、
自己切页。

## 2. 拉一页

```jsonc
// ui.views -> 导航列表
{ "kind": "views", "views": [{ "name": "ideas", "title": "灵感", "icon": "ideas" }] }

// ui.view(name) -> 一页的页树 + 数据快照
{
  "kind": "tree",
  "root": { /* dendro.tree/1 node；chain 只写页内相对值 */ },
  "data": { "ideas.feed": { "items": [ /* … */ ] } }
}
```

- `root.chain` 由插件写成相对值（根 = 自己的 id）；引擎挂载时重算整棵页树的 chain，
  前缀是页面容器的 chain。
- `data` 可省；每个 source `{items}` 或 `{value}` 二选一。
- 引擎用 `views` 建导航；切页 = 换页面容器那一棵子树，不经过 Python 事件。

## 3. 更新三种

`ui.event` 的回包、`ui.changed` 的推送同形：

```jsonc
{
  "kind": "updates",
  "view": "ideas",
  "updates": [
    { "kind": "tree", "root": { /* 新页树 */ }, "data": { /* 可选 */ } },
    { "kind": "node", "id": "0123456789abcdef", "root": { /* 新子树 */ } },
    { "kind": "data", "source": "ideas.feed", "items": [ /* 全量 */ ] }
  ]
}
```

| kind   | 粒度                         | 引擎做什么                                   | 频率 |
| ------ | ---------------------------- | -------------------------------------------- | ---- |
| tree   | 整页                         | 换页面容器的子树，重建这一页                 | 最低 |
| node   | 某个本地 id 往下的子树       | 按 id 找已挂节点，replace 那棵子树           | 次之 |
| data   | 一个数据源                   | 写 `document.data`，按 key reconcile 集合   | 最高 |

- **没有版本号 / base / seq**：页树 / 节点 / 数据都是快照；重复到达无害，丢了重发即可。
- 数据 revision 由引擎自己涨；线上不传。
- 一个 handler 里调用的 `data / update / refresh` 合成一批；异步调用直接推 `ui.changed`。
- 找不到节点 id：引擎回“重发整页”，宿主自动重拉 `ui.view`。生产者不用维护文档状态。

## 4. 事件

渲染层只把节点的 `on` 当 handler id。点击后宿主调 `ui.event`：

```jsonc
{ "handler": "tree:<nodeId>:click", "payload": {} }
```

- 集合实例共享模板 handler；payload 自动带 `item = <条目 key>`，调用方已有 `item` 时保留。
- 未知 handler 抛 `LookupError`；最近三代 handler 留宽限，卸载时排队的提交不丢。
- 事件回包是 §3 的 `updates`；引擎串行应用，导航 / 焦点 / 滚动保持。

## 5. 引擎 root

```text
app
├── column(nav)      page-link × N（active / 点击 → 本地切页）
└── column(main)
    └── column(page) ← 一页内容整棵挂在这里
```

- id / chain / order 全由引擎生成（[contract/shell.ts](../../app/ui-engine/src/contract/shell.ts)），
  插件不需要知道任何 root id。
- 页面容器是唯一挂载点；多区域 / 一个插件多棵树时再加具名 `slot`，现在不预埋。
- 构建期用同一套规则生成每页文档（[build](build.md)）。

## 6. 作者 API

```python
from omora.sdk import Context, Data, For, data, item, refresh, update

class Ideas:
    name = "ideas"

    def apply(self, ctx: Context) -> None:
        ui = ctx.resolve("ui")
        feed = Data("ideas.feed")

        def view() -> object:
            return Column(For(feed, item=Row(Text(item.title))))

        ui.add_view(ctx, "ideas", "灵感", view, icon="ideas")
        data(feed, items=[{"id": "1", "title": "第一条"}])
```

- 页 = `build()` 返回的 Node；节点对象就是 `update` 的句柄；数据只带 source 和值。
- `refresh()` 重算当前视图；异步里可写 `refresh(view="ideas")`。
- 不再有 `Page` / `PageHandle` / `Collection` / `bound` / `base` / `partial` / `ops`。
  `Page` 仍被旧 build 函数暂时接受，下一步删。

## 7. 失败与诊断

- 页树形状：`E-TREE-*`（id / chain / kind / payload），挂载前拒绝，旧树不动。
- 节点更新：目标缺失 → 重拉整页；形状 / chain / order 错 → 整批不生效。
- 数据：坏条目跳过（`E-TEMPLATE`），整条 data 仍写；渲染器只 reconcile 变化条目。
- 诊断带 code / path / message；不使连接断开，也不让旧树失效。

## 8. 非目标

- 引擎级权限 / 审计 / 可篡改权：页面差异归插件树结构，宿主策略还没接。
- 树内规则（`reactions`）、远程来源、运行后来源：未接。
- 多客户端会话 / 版本协商：两端同版发布，不引入版本号。
