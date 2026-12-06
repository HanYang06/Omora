# V1 树：静态结构与最小节点更新

> 状态：**唯一格式与默认入口**（2026-12-07）。旧 Slot（`dendro.ui/1`）已删除，
> 作为历史留在 [ADR-0004](../decisions/0004-static-tree-minimal-updates.md)、
> [archive](../engine/archive/) 与 [changelog](../changelog.md)。
> **root 已归引擎**，协议见 [view-protocol](../engine/view-protocol.md) 与
> [ADR-0010](../decisions/0010-engine-owns-root.md)；运行时见 [tree-runtime](../engine/tree-runtime.md)。

## 0. 它解决的两个同源缺陷

### 0.1 每事件全树重建

旧链路：**事件 → 整份 view 重新序列化 → 整帧传输 → 全树链接 → 全树替换 → 按 id diff → DOM**。
每一层都是 O(N)，N 是整页节点数。

### 0.2 运行时组织树

旧结构是多个局部树 + 集合模板，启动与切页都要在运行时链接成权威根树；
静态构建只覆盖空态骨架。

两个缺陷同源：**结构在运行时才成立**。V1 的答案：结构在构建期 compose，
节点按稳定 id / chain / order 可寻址，更新只带差异。

## 1. 现在的链路（已实现）

```text
插件（omora.sdk.ui 的 Node + Data/For）
  → sdk/tree_build：升成 dendro.tree/1 的一页页树
  → ui.views / ui.view：导航列表 + 页树 + 数据快照
  → 引擎 root（contract/shell）：页树 rechain 后挂页面容器
  → 事件：ui.event → 一批 updates
      ├─ tree  / node / data 三种快照
      └─ 引擎映射成内部 ops（replace / mount / data），按 id patch
  → 异步变化：ui.changed 推同一形状 updates
```

- 构建期：`scripts/static_tree.py` → 视图页树 → `dist/tree/` 每页文档；
  `?engine=tree` 预览消费。
- 默认入口：引擎持有 root 的视图主会话；`?engine=tree` / `virtual` / `dialog` 是内置预览。
- 线上没有 `base / partials / ops / version`；ops 是引擎内部补丁。
- `ui.changed` 推同一形状的 `updates`，客户端与事件共用一条串行队列。

## 2. 现在做到哪

| 能力                              | 状态             | 证据                                                                                                               |
| --------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| 节点契约 + schema + 跨语言校验    | 已落             | `schema/tree/`、`contract/tree.ts`、`sdk/tree.py`                                                                  |
| 构建期装配 + 诊断                 | 已落             | `build/tree/artifacts.ts` + `contract/shell` / `rechain`（E-TREE-*）                                              |
| 真实页面构建期装配                | 已落（四页）     | `scripts/static_tree.py` → `dist/tree/pages/*.json`                                                                |
| 构建门禁（形状 / 语义 / kind）    | 已落             | `build/vite-tree.ts`、`scripts/tree_artifacts.py`、`E-TREE-KIND`                                                   |
| runtime mount / replace / dispose | 已落             | `engine/tree/runtime.ts`、`app/tree/tree_host.ts`                                                                  |
| ops（引擎内部）                   | 已落             | `engine/tree/ops.ts`、`apply.ts`、`runtime_update.ts`                                                             |
| 默认入口 + 事件 + 异步推送        | 已落             | `ui.views` / `ui.view` / `ui.event` / `ui.changed`；`app/tree/view_session.ts`                                   |
| authoring 面（Node + Data/For）   | 已落             | `app/sdk/omora/sdk/ui.py`、`tree_build.py`；`view_runtime.py`                                                     |
| collection 运行期原语             | 已落（TS）       | `engine/tree/collection.ts`、`runtime_collections.ts`                                                              |
| Python 脏节点产线                 | **不默认做**     | 节点更新先用整棵子树 replace；实测需要再加引擎内部 diff（[ADR-0010](../decisions/0010-engine-owns-root.md)）          |
| data / collection 产线            | **已落**         | `data(feed, items=…)` 发全量；SDK 用 `For` + `item.title`；ideas 的 rail / feed 用上                               |
| 类型检查后半                      | **已落**         | kind settings 契约由 Python 节点类生成；键 / 类型 / `bind` 位置出 warning（ADR-0007）                              |
| 权限 / 审计 / 规则                | **未落**         | V1 引擎不判定权限；`reactions` 留 v2                                                                               |
| 复杂度护栏                        | **已落**         | 计数棘轮进 CI + ideas 页常数断言（50 / 500 条，页面树一样大）                                                      |

## 3. 三条硬要求

1. **原子**：一批 ops 要么全应用，要么全回滚，不留半棵树。
2. **版本**：`base` / `document` / `seq` 一致；差分表达不了就整树兜底，不猜。
3. **可测**：跨语言 fixture 钉住形状；复杂度斜率钉住“事件 → DOM 不随总节点数增长”。

## 4. 迁移顺序（已完成的部分）

1. ~~冻结 ops 形状 + 跨语言 fixture~~（已落）。
2. ~~Python 发射端：由整页文档差分出 ops~~（已落；按 ADR-0005，下一步是 data / collection 与护栏）。
3. ~~TS 应用端：按 id 原子 apply，不重链~~（已落）。
4. ~~真实页面构建期 compose~~（四页已落）。
5. ~~页面插件接 V1~~（页面仍经 `tree_build` 桥，但默认入口已只走 V1）。
6. ~~删除旧 Slot 默认路径~~（TS / Python 两条拆桥分支已删）。

## 5. 核心与非核心

**核心（引擎收口）**：

- data / collection 产线：Python 发 `data` op；collection 编写端（templates + bind）已落，ideas 的 rail / feed 用上；
  `changes` 增量已落（发送端自动降级、文档层折叠）。
- 护栏：事件 → DOM 的工作量不随总节点数增长，进 CI（棘轮 + ideas 页常数断言）。
- Python 脏节点产线：按 [ADR-0005](../decisions/0005-data-collection-before-dirty-nodes.md) 后置——
  列表 O(k) 靠 keyed collection，不靠脏子树。
- 权限 / 审计接 V1（宿主策略 + guard 注入点）。

**非核心（随业务与维护补）**：

- 组件词表补齐（按页面需要）。
- 树内规则 `reactions`、观察 / 拦截钩子。
- 远程 / 运行后来源、订阅、媒体登记。
- 集合嵌套、窗口化、坏条目隔离的产线部分。
- schema 单一来源与代码生成。

## 6. 为什么先结构、后更新

结构先立住，更新才有基准：先冻结文档与 ops 形状、构建期 compose、运行时挂载；
再补最小更新与协议。倒过来做（先做增量更新）没有稳定的文档形状可依。
拆桥已经完成，现在是“把 O(N) 的产线换成 O(k) 的产线”。
