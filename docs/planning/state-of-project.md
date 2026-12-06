# 项目现状（2026-12-07）

> 状态：**阶段快照**。每次阶段复盘重写，不滚动追加。
> 只回答三件事：现在有什么、哪些说法和代码对不上、哪些债在拖后腿。
> 方向看 [路线图](../roadmap.md)，目标架构看 [V1 树](v1-tree.md)，队列看 [TODO](../todo.md)。

## 0. 怎么得到的

- **读**：`docs/` 现行文档 + 代码目录 + 本次视图协议改造的提交。
- **跑**：pytest、vitest、tsc、ruff、mypy、eslint、prettier、`vite build`、
  `pnpm --dir app/ui-engine snapshot`、`scripts/tree_artifacts.py`。
- **数**：测试数由命令统计，文档自述不作数。

## 1. 事实基线

| 项          | 实测（2026-12-07）                                    | 口径                                        |
| ----------- | ----------------------------------------------------- | ------------------------------------------- |
| 界面格式    | **只有 `dendro.tree/1`**；旧 Slot 已删                | 代码 + 文档                                 |
| 默认入口    | 引擎持有 root 的视图主会话（`ui.views / ui.view`）    | `app/ui-engine/src/app/main.ts`             |
| 更新        | 页树 / 节点 / 数据三种 `updates`；没有 base / seq     | [view-protocol](../engine/view-protocol.md) |
| Python 测试 | **420** 条                                            | `uv run pytest -q`                          |
| TS 测试     | **484** 条                                            | `vitest run`                                |
| 浏览器测试  | 4 条（tree 预览 + a11y、virtual、dialog）             | Playwright                                  |
| 构建        | 视图页树 → 每页文档 + manifest，`tree_artifacts` 通过 | `vite build` + 脚本                         |
| 版本        | 0.1.0；0 tag、0 release                               | `VERSION` / `git tag`                       |
| 门禁        | 绿                                                    | 上面列出的命令                              |

## 2. 演进脉络（到视图协议为止）

| 日期        | 做了什么                                                                            | 留下什么                    |
| ----------- | ----------------------------------------------------------------------------------- | --------------------------- |
| 11-07~15    | 内核 / SDK / 插件骨架；三栏灵感页、搜索、捕捉；Slot 文档运行时                      | 产品雏形 + 第一代 UI 运行时 |
| 11-16~20    | V1 树契约、compose、runtime、拆桥；Slot 删除                                        | 单一格式、单一入口          |
| 11-22~12-06 | data / collection、类型检查、布局、暗色、复杂度护栏                                 | 数据驱动页面 + 质量护栏     |
| 12-07       | **root 归引擎**：视图协议、三种更新、SDK 收口；删运行时旧链路与构建期 base/partials | 插件无状态、引擎持有 root   |

## 3. 真实的能力边界

### 3.1 产品现在能做什么

- **三栏首页**：56px 图标栏 + 索引栏 + 主区；灵感、项目、需求、插件四个入口。
- **搜索**：标题子串匹配，出联想，回车进结果页，结果带命中片段。
- **捕捉**：文字、录音（波形 / 暂停 / 按住空格对讲 / 录了即存）、录像（HTTP 媒体通道）。
- **组织**：置顶、归档、详情页、标签；索引栏全量列表。
- **持久化**：SQLite + 媒体文件，都在 `.omora/`。
- **默认链路**：插件 `add_view + build()` → `ui.views / ui.view` → 引擎 root 挂载；
  点击 → `ui.event` → `updates` 就地 patch；`ui.changed` 推异步变化。

### 3.2 产品现在不能做什么

- 不能新建项目 / 需求；两个页面是空页。
- 不能让灵感、项目、需求互相关联。
- 不能跨域检索；搜索只搜 `ideas.title` / `tags`。
- 不能转写、不能 AI、不能窄屏、不能多端。
- 不能部署成网页：没有 server 入口，只有 `omora dev`。
- 没有发布物：无 tag、无安装包、无 release notes。

### 3.3 引擎现在能做什么

- **root**：引擎生成 app / 导航 / 主区 / 页面容器；导航本地切页。
- **协议**：`ui.views / ui.view / ui.event / ui.changed`；页树 / 节点 / 数据三种 update。
- **运行时**：mount / replace / dispose、原子回滚、DOM 复用、集合 keyed reconcile、
  焦点 / 滚动保持；ops 只作内部补丁。
- **作者 API**：`add_view + build()`、`Data / For`、`data / update / refresh`；
  `item.title` bind；节点对象即 `update` 句柄。
- **构建**：`omora.view.build/1` → `dist/tree/` 每页文档 + manifest；dev / build 同形。
- **组件**：kind 词表 + `app` / `page-link` / `dialog` / `virtual-list`；主题 token / 暗色。
- **桌面壳**：Electron 主进程在 `app/ui-engine/shell/`。

### 3.4 引擎还没做完

- `Page` 类仍被 build 函数暂时接受；下一步让 `view()` 直接返回 Node 并删掉。
- 15 个零消费者 kind 还在（表单控件、tabs/accordion、icon/recorder/slot 等）。
- `renderer/renderer.ts` 仍只给组件单测用；生产路径不碰。
- 节点更新目前用整棵子树替换；真正的最小 DOM diff 还没在引擎内部做。
- 树内规则（`reactions`）、权限 / 审计接 V1、远程 / 运行后来源未接。
- 多区域 / 一个插件多棵树（具名 slot）未接。
- 绑定值的运行时类型检查未接。
- Electron 实机视觉走查未做。

## 4. 债（按代价排序）

| 债             | 证据                                  | 代价                             | 处理窗口   |
| -------------- | ------------------------------------- | -------------------------------- | ---------- |
| 文档仍有旧口径 | `engine/*`、`roadmap` 部分段落        | 后来人读错架构                   | 现期       |
| 死面未清       | 15 个零消费者 kind、`DomRenderer`     | 表面积、维护成本                 | 现期       |
| 节点更新粒度   | 引擎用 `replace` 整棵子树             | 大容器更新会重建整棵 DOM         | 有真实需求 |
| 无权限 / 审计  | V1 引擎没有 guard 检查点              | 只能靠进程内约束                 | 近期       |
| 无迁移 runner  | 开发期 DROP、发布期报错退出           | 第一次发布后每加字段都要手写迁移 | 0.2 前     |
| 无发布流程     | 0 tag、0 release、无安装包            | “能跑”无法交付给用户             | 长期前段   |
| 安全 advisory  | 1 high 临时 ignore；5 moderate 未评估 | 供应链风险，且有复审期限         | 12-31 前   |
| 产品闭环缺失   | Project 空页；Idea 无关联 / 转写      | 核心价值未兑现                   | 长期       |

## 5. 文档与代码对不上的地方

| 位置                              | 曾经的说法                     | 现在                                            |
| --------------------------------- | ------------------------------ | ----------------------------------------------- |
| `ARCHITECTURE` §6/§7              | tree-live + base/partials/ops  | 已改：视图协议 + 三种 update                    |
| `engine/README`                   | Slot / ops 主线                | 已重写：视图协议索引 + 历史分区                 |
| `engine/wire` / `build`           | ui.tree + compose              | 已重写：views/view + 视图页树构建               |
| `design/authoring`                | Page / PageHandle / Collection | 已重写：add_view + Data/For + 三动词            |
| `engine/tree-ops`                 | Python 产 ops                  | 已改：引擎内部补丁                              |
| `engine/tree-runtime`             | tree-live / ops 主路径         | 已改：view 主会话                               |
| `engine/testing`                  | 465 / 499 条                   | 已改：420 / 484 条                              |
| `roadmap` / `engine-capabilities` | 旧 M1–M6 口径                  | 部分改：root 归引擎已注记；能力仍按真实页面触发 |

## 6. 这份快照没做的事

- 没有改任何代码（快照本身）。
- 没有改写 ADR / archive / changelog 里的历史记录。
- 没有做 Electron 实机走查。
