# Dendrolink（Dendro）· 树运行时

> **Dendrolink：引擎持有 root，插件交局部页树，引擎按 id 最小更新。**
>
> 状态：**现状**（2026-12-07）。`dendro.tree/1` 是唯一节点格式；默认入口是引擎持有
> root 的视图主会话。旧 Slot 文档运行时（`dendro.ui/1`、链接期组合、base + partials、
> Python ops）已删除，历史留在 [decisions/](../decisions/)、[archive/](archive/) 与
> [changelog](../changelog.md)。
> 决定见 [ADR-0004](../decisions/0004-static-tree-minimal-updates.md) 与
> [ADR-0010](../decisions/0010-engine-owns-root.md)。

## 1. 它现在是什么

- **root 在引擎**：app / 导航 / 主区 / 页面容器由引擎生成；id / chain / order 由引擎算。
- **插件登记视图**：`ui.add_view(...)` + `build() -> Node`；不持有页面 / root。
- **拉一页**：`ui.views` 拿导航，`ui.view(name)` 拿页树 + 数据快照，引擎 compose 后挂载。
- **更新三种**：页树 / 节点 / 数据；`ui.event` 回一批 `updates`，`ui.changed` 推同一形状。
- **ops 是引擎内部**：`applyOps` 仍做版本 / 原子 / 路径复制 / 最小 patch，但 producer 是引擎，
  线上不再有 `base / document / seq`。
- **构建期同源**：`static_tree` 输出视图页树；artifact 用同一套 root / rechain 规则生成每页文档。
- **持久化**：引擎不落盘；构建产物是静态快照。

## 2. 文档地图

现行事实来源：

| 文档                                         | 负责什么                                                          |
| -------------------------------------------- | ----------------------------------------------------------------- |
| [view-protocol.md](view-protocol.md)         | **现行线上协议**：`views / view / event / changed`、三种更新、事件 |
| [wire.md](wire.md)                           | 帧形状索引；指向 view-protocol                                    |
| [tree-runtime.md](tree-runtime.md)           | 引擎 root、TreeRuntime、DOM 宿主、失败与回退                      |
| [build.md](build.md)                         | `omora.view.build/1` 输入 → `dist/tree/` 产物                   |
| [renderer.md](renderer.md)                   | kind 接口、DOM 协调、V1 适配层                                    |
| [components.md](components.md)               | 组件词表、authoring API、kind settings 契约                       |
| [tree-ops.md](tree-ops.md)                   | **引擎内部** ops：形状、版本、原子、路径复制                      |
| [layering.md](layering.md)                   | 当前目录分层与依赖方向                                            |
| [testing.md](testing.md)                     | 测试分层、命令、覆盖范围                                          |
| [collection.md](collection.md)               | 集合展开、keyed reconcile、data 形状                              |
| [runtime-semantics.md](runtime-semantics.md) | 数据权威、权限边界、失败语义（部分仍是 V1 口径）                  |

写插件页面的现行范式见 [authoring](../design/authoring.md)。

历史（Slot 时期，代码已删除，仅作设计记录）：

| 文档                                         | 记的是什么                          |
| -------------------------------------------- | ----------------------------------- |
| [contract.md](contract.md)                   | Slot 节点信封、`dendro.ui/1` 契约  |
| [addressing.md](addressing.md)               | Slot 的 code / chain / 三张索引     |
| [structure.md](structure.md)                 | 窗口 / 页面 / 层 / 布局、启动骨架   |
| [rules.md](rules.md)                         | 触发 × 效果闭集                     |
| [composition.md](composition.md)             | 链接期组合、诊断码、局部树          |
| [updates.md](updates.md)                     | Slot 的三级更新                     |
| [permissions.md](permissions.md)             | Slot 时期的权限薄层                 |
| [runtime.md](runtime.md)                     | Slot 时期的 EngineRuntime / 指标    |
| [migration.md](migration.md)                 | legacy → Slot 的迁移记录            |
| [archive/](archive/)                         | 更早的提案与旧设计                  |

## 3. 阅读顺序

1. 本文：现状与文档地图。
2. [view-protocol.md](view-protocol.md)：线上协议与三种更新。
3. [tree-runtime.md](tree-runtime.md) + [tree-ops.md](tree-ops.md)：引擎怎么挂、怎么 patch。
4. [build.md](build.md) + [wire.md](wire.md)：构建产物从哪来。
5. [layering.md](layering.md) + [renderer.md](renderer.md) + [components.md](components.md)：代码怎么分层、怎么写组件。
6. [testing.md](testing.md)：拿什么验收。

## 4. 实现状态

**已落**（2026-12-07）：

- `dendro.tree/1` 契约、schema、Python / TS 校验、跨语言示例；
- 引擎 root（app / 导航 / 主区 / 页面容器）、导航本地切页、页面容器挂载；
- 视图服务：`ui.views / ui.view / ui.event / ui.changed`，批更新串行应用；
- 三种更新：页树 replace、节点 replace、数据 data op + collection reconcile；
- 引擎内部 ops：版本 / 原子 / 路径复制 / 回滚 / 最小 patch / 集合 keyed reconcile；
- 作者 API：`Data / For / data / update / refresh`、`item.title` bind、节点对象句柄；
- 四页（ideas / projects / requirements / plugins）走视图路径；默认入口 rooted；
- 构建期：`omora.view.build/1` → 每页文档 + manifest，dev / build 同形；
- 事件复杂度计量与棘轮（build / compose / walk）；
- 节点 `class` token（SDK / 词表产）与 kind settings 契约（warning）；i18n / 逐节点 css 已删。

**还没落**：

- 文档全面收口（本文件与 view-protocol 已改，其余旧页逐步改）；
- `Page` 类仍被 build 函数暂时接受，下一步删；
- 树内规则（`reactions`）、权限 / 审计接 V1、远程 / 运行后来源；
- 生成的 TS 类型接进渲染器、绑定值的运行时类型检查；
- 多区域 / 一个插件多棵树（具名 slot）；
- Electron 实机视觉走查。

## 5. 术语

| 词             | 意思                                                                 |
| -------------- | -------------------------------------------------------------------- |
| **V1 树**      | `dendro.tree/1` 文档：稳定 id / chain / order 的节点树              |
| **root**       | 引擎持有的骨架：app + 导航 + 主区 + 页面容器                          |
| **页树**       | 插件交的一页内容：根节点 + 相对 chain；引擎挂载时重算                 |
| **update**     | 一批里的页树 / 节点 / 数据快照；三种粒度                              |
| **ops**        | 引擎内部按 id 改文档的原子批量；不再上线                              |
| **ui.changed** | 异步变化的推送帧，payload 与 `ui.event` 的 `updates` 同形          |

## 6. 历史阶段（Slot 时期，已结束）

| 阶段  | 内容                                          | 结局                       |
| ----- | --------------------------------------------- | -------------------------- |
| S0–S2 | 仓库结构、Slot 契约、链接期组合与构建门禁     | 代码已删，记录在 migration |
| S3–S4 | 三级更新、集合绑定、权限薄层、EngineRuntime   | 代码已删，记录在 migration |
| S5–S6 | 来源宿主、渲染节点统计、Slot 主会话、启动骨架 | 代码已删，记录在 migration |
| S7    | 运行后来源示例                                | 随 Slot 删除，未迁 V1      |

## 7. 文档状态约定

每份文档头部写一行状态，四档：

- **现状**：代码已实现，文档描述当前行为；
- **已定未实现**：契约已定，代码还没跟上；
- **提案**：还在讨论，可能变；
- **历史**：保留设计记录，不再代表代码现状。
