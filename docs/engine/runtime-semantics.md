# 运行时语义：数据、行为、所有权、协议、持久化、失败

> 状态：**现状**（2026-12-07）。root 归引擎；线上协议以 [view-protocol](view-protocol.md)
> 为准，本文只写语义边界。Slot 的 `rules.md` / `permissions.md` 是历史设计。
> 相关：[V1 树](../planning/v1-tree.md) · [tree-runtime](tree-runtime.md) · [tree-ops](tree-ops.md)

## 0. 一条主线

- **root 是引擎的真值**：app / 导航 / 主区 / 页面容器由引擎持有；插件只交页树。
- **页树 / 数据是生产者的快照**：没有共享文档版本，重发即可。
- **所有变化走引擎内部管线**：

```text
ui.view / ui.event / ui.changed
  → 页树 / 节点 / 数据 update
  → 引擎映射成内部 ops（replace / mount / data）
  → applyOps（版本 / 原子 / 路径复制）
  → changed → 运行时 patch → DOM
```

- 生产者不维护 `base / document / seq`；找不到节点就回“重发整页”。
- 整页 `tree` 用于首次、切页、结构变化；节点 `node` / 数据 `data` 是常用路径。
- “脏节点产线”不再是默认任务；节点更新用整棵子树 replace，实测需要再加内部 diff。

## 1. 数据权威

```jsonc
"data": {
  "ideas.feed": { "revision": 6, "items": [{ "id": "43", "template": "item", "title": "…" }] },
  "net.status":  { "revision": 1, "value": { "connected": true } }
}
```

- 一个 source 只有一种形态：`value`（标量 / 对象）或 `items`（集合）。
- **引擎是唯一写入者**：只有 `data` update 写 `document.data`；revision 由引擎自增，线上不传。
- 生命周期：V1 不做自动 GC；数据先到、视图后到是正常顺序。
- 绑定：集合模板内是 `item.<field>`；`collection.source` 对应 `data[source].items`。
- 集合实例由运行时按 `source + key + template` 派生，**不进文档**；条目变化只走 `data`。

## 2. 行为模型

- `on` 是唯一的行为绑定：事件名 → handler id（来源注册的不透明字符串）。
- 事件走 `ui.event`：`{handler, payload}`；宿主路由给来源，来源回一批 `updates`。
- **V1 不执行树内规则**：没有 `reactions`；`emit` 字段保留但未使用；
  state / 条件都在来源侧，文档只带已解析的结构。
- handler 生命周期跟来源；最近三代留宽限，过期后未知 handler → 诊断，不静默。
- 动作可以异步；宿主串行化响应；批与批之间顺序应用。
- 规则闭集（v2 预留，不在 V1）：触发 `event / data / lifecycle / route`；效果
  `update / mount / unmount / replace / navigate / dispatch / emit`；规则是数据，不是程序。

## 3. 所有权 / 权限的边界

- **结构所有权是树的事实**：父持有子，树本身就说清“谁是谁的爹”。
- **来源归属是宿主事实**：哪个连接 / 来源挂了哪个节点，宿主自己记；引擎不维护 owner。
- **权限是宿主策略**：能力表、默认分层、跨来源规则、grant、审计口径，全在宿主；
  引擎不认识 `read / mount / update …`，也不解释 `settings.open`。
- 引擎只做一件事：结构操作前调用宿主注入的 `guard(op, context)`；拒绝 → 整批不生效，
  诊断原样透传。
- 树格式不携带权限：`/1` 没有 `grant`、没有 `open` 字段；文档 `ledger` 是可选来源元数据，
  引擎不解释。
- 这不是安全边界：进程内来源可以绕过引擎 API；真正的隔离要等进程化 / 沙箱。

## 4. 协议

线上只有 `call / result / error / event` 四种帧（net 插件实现）：

| 调用 / 推送       | 方向          | 用途                                       |
| ----------------- | ------------- | ------------------------------------------ |
| `ui.views`       | 客户端 → 来源 | 导航列表                                   |
| `ui.view`        | 客户端 → 来源 | 一页页树 + 数据快照                        |
| `ui.event`       | 客户端 → 来源 | 事件回传（handler + payload）→ 一批 updates |
| `ui.changed`     | 来源 → 客户端 | 异步变化，payload 同 `updates`            |
| `diagnostics`    | 引擎 / 宿主   | 拒绝、失败、告警；带 `code / path / message` |

- 没有 `base / document / seq`；快照幂等，丢了重发。
- 传输不归引擎：net 插件负责收发 / 订阅 / 重连；引擎只认形状。

## 5. 持久化

- 引擎**不持久化文档**：durable 数据归 store，文档版本只在运行时有效。
- 唯一的“快照”是构建产物（`dist/tree/` + manifest）；默认主会话不读它，从 Python 拉视图。
- schema：`/1` 内加可选字段不破坏；破坏性改动 → `/2` + `migrateDocument`；
  未知 schema → 诊断 + 全量重载。
- 重连快照 = 重新 `ui.views / ui.view`；V1 不做引擎侧 journal / cache。
- 迁移 runner 是 0.2 的事（store 字段），不在引擎。

## 6. 失败

- **批失败**：文档与 DOM 都不变，回诊断；宿主重拉整页。
- **条目坏**（collection）：只丢该条 + `E-TEMPLATE`，列表其余继续。
- **渲染失败**：整批回滚（原子），不留半棵树。
- **节点目标缺失**：回“重发整页”，不猜位置。
- **未知 kind**：构建期失败；运行时 `E-TREE-KIND` 直接挂载失败，不画占位。
- **诊断形状**：`{code, path, message}`；日志 + 状态栏，不静默空白。

## 7. 决策清单

| 维度     | 决定                                                            |
| -------- | --------------------------------------------------------------- |
| root     | 引擎持有；插件不持有页面 / root                                  |
| 数据形态 | `data[source] = {revision, value \| items}`；集合实例不进文档   |
| 写入权   | 只有引擎写 `document.data`；source 由生产者发布                 |
| 更新     | 页树 / 节点 / 数据三种快照；ops 内部                              |
| 权限     | 宿主 guard；引擎不判定                                          |
| 持久化   | 引擎不落盘；构建产物是静态快照                                  |
