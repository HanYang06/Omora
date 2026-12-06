# 线上形状：视图、更新与事件

> 状态：**现状**（2026-12-07）。`dendro.tree/1` 是唯一节点格式；线上没有
> base / partials / ops / version。协议细节见 [view-protocol](view-protocol.md)；
> 帧 / 传输 / 订阅归 [协议设计](../design/protocol.md)。运行时见
> [tree-runtime](tree-runtime.md)。

## 0. 范围

连接层仍是 `call / result / error / event` 四种帧（net 插件实现），内核不解析。
本文只写引擎 payload 的形状与调用方式。

## 1. 拉列表与页树

```jsonc
// call ui.views {}
{ "kind": "views", "views": [{ "name": "ideas", "title": "灵感", "icon": "ideas" }] }

// call ui.view { "name": "ideas" }
{
  "kind": "tree",
  "root": { /* dendro.tree/1 node */ },
  "data": { "ideas.feed": { "items": [/* … */] } }
}
```

- `root.chain` 是页内相对值；引擎挂载时按页面容器前缀重算。
- `data` 可省；每个 source `{items}` 或 `{value}` 二选一。
- 导航由 `views` 生成；切页是引擎本地行为，不发 `ui.event`。

## 2. 事件与批更新

```jsonc
// call ui.event { "handler": "tree:<nodeId>:click", "payload": {} }
{
  "kind": "updates",
  "view": "ideas",
  "updates": [
    { "kind": "tree", "root": { /* 新页树 */ }, "data": { /* 可选 */ } },
    { "kind": "node", "id": "0123456789abcdef", "root": { /* 新子树 */ } },
    { "kind": "data", "source": "ideas.feed", "items": [/* 全量 */] }
  ]
}
```

- 三种更新按声明序应用；一条 handler 里多次调用合成一批。
- `tree` 换页面容器子树；`node` 按本地 id 换子树；`data` 只改数据、reconcile 集合。
- 无版本号：快照幂等；目标缺失时引擎回“重发整页”，宿主重拉 `ui.view`。

## 3. 异步变化

`ui.changed` 推一帧与 §2 同形的 `updates`（`topic = "ui.changed"`）：

- 只处理当前视图的批；非当前视图的批直接丢，切页时重新 `ui.view`；
- 与事件回包共用一条串行队列；导航 / 焦点 / 滚动保持。

## 4. 事件回传

渲染层把节点的 `on` 映射成 handler id（不透明字符串）。点击后宿主调 `ui.event`：

- 集合实例共享模板 handler；运行时在 payload 补 `item = <条目 key>`，调用方已有
  `item` 时保留；key 里不能有 `/`。
- 未知 handler → `LookupError`；最近三代 handler 留宽限，卸载时排队的提交不丢。

## 5. 诊断与失败

- Python 侧诊断：`{code, path, message}`，形状 / 未知 handler / 坏数据带现场。
- TS 侧：页树形状 `E-TREE-*` 在挂载前拒绝；ops 形状 `E-PAYLOAD`、版本 `E-VERSION`、
  目标缺失 / chain / order 错误整批不生效；运行时 patch 失败整批回滚，保留旧树。
- 诊断不使连接断开，也不让旧树失效；客户端保留最后一份合法文档。

## 6. 跨语言契约

- 节点 / 文档形状：`schema/tree/tree.schema.json`（Python `sdk/tree.py`、TS
  `contract/tree.ts` 共用；正负例在 `schema/tree/example` / `invalid`）。
- 构建输入：`omora.view.build/1`（`scripts/static_tree.py` + `build/tree/artifacts.ts`）。
- 构建产物：`omora.tree.build/1` manifest + 每页 `dendro.tree/1` 文档。
- 视图 / 更新形状：`contract/view.ts` 的解析器与测试 fixture。

## 7. 与帧集合的关系

[runtime-semantics](runtime-semantics.md) §4 用 `document / ops / dispatch / diagnostics`
描述引擎语义上的四种东西。线上没有单独的 `document` / `dispatch` 帧：
`ui.views / ui.view` 是普通 call，`updates` 是 `ui.event` 的 result 或 `ui.changed` 的 event，
事件回传是一次普通 call，诊断随 result / event / error 回来。

## 8. 未定

- 多区域 / 一个插件多棵树的具名 slot；
- 重连增量日志 / 追赶（当前直接重拉 `ui.views / ui.view`）；
- 远程 / 运行后来源；
- 多客户端会话标识是否进帧。
