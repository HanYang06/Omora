# 更新日志

> 只记已经完成、可验证的变化。方向在 [路线图](roadmap.md)，未完成在 [TODO](todo.md)。

## 2026-12-07

- **root 归引擎**：新增 [视图协议](engine/view-protocol.md) 与 [ADR-0010](decisions/0010-engine-owns-root.md)。引擎建 app / 导航 / 主区 / 页面容器；插件 `add_view + build()` 交页树，不持有 root / 页面句柄。
- **线上更新收口**：`ui.views / ui.view / ui.event / ui.changed`；只有页树 / 节点 / 数据三种 update，没有 base / partials / ops / version。ops 退回引擎内部，`applyOps` 仍做版本 / 原子 / 路径复制 / 最小 patch。
- **SDK 收口**：`Data / For / data / update / refresh`；`item.title` 直接写 bind；节点对象就是 `update` 句柄。旧 `PageHandle / Collection / bound / source / key / templates` 不再出现在新页面里。
- **删旧链路**：Python `Ui.tree / tree_event / base_document / nav_partials / content_partial / build_page / compose / tree_diff / tree_ops / _changes / _handle`；TS `app/tree/live.ts`、`link/tree_compose.ts`、`build/tree/index.ts` 及其测试。运行时旧路径净删约 2900 行。
- **默认入口切换**：空查询进入引擎持有 root 的主会话；旧 `?engine=tree-live` 回退删除。
- **构建期迁移**：`static-tree.json` 改为 `omora.view.build/1`（views + root + data）；artifact 用 `contract/shell` + `contract/rechain` 生成每页 `dendro.tree/1` 文档，`dist/tree` / manifest 形状不变。
- **测试迁移**：ideas / capture / hotkey / manager / socket 端到端全部改走视图路径；新增视图服务、更新层、root、SDK API 测试。当前 pytest 404、vitest 428、Playwright 4；构建 / 静态产物 / Python 语义校验全过。
- **删 i18n**：`i18n` / `messages` / `locale` 字段、`intl-messageformat`、渲染器解析分支与测试；没有生产者，也没有消费者。产物 JS 从 327KB 降到 292KB。
- **css → class**：节点 `css` 声明块通道改为 `class` token；SDK 用 `cls()` 挂 token，引擎只贴 class，CSS 由词表 / SDK 提供。删 `node_css.py` / `node_css.ts` 与 hash 注入器；`E-TREE-CSS` 删除；ideas 长标题改用 `.omora-wrap`。ADR-0006 废弃。
- **删 stryker**：配置引用已删除的 `src/core/types.ts`，CI 不跑；移除配置 / devDependencies / 本地 `.stryker-tmp`，lockfile 净删约 1300 行。
- **词表收口**：删 15 个零消费者 kind（表单控件、tabs/accordion、icon/recorder/slot 等）及其 Python authoring 类、TS 实现、测试；`kinds.json` 39 → 24。删 `Page` 作者类，`build()` 直接返回 Node；`serialize` / `controls.py` 一并删除。
- **生成物归位**：`static-tree.json` 不再由 Python 写、也不再提交。Python 的 `static_tree.py` 只打 stdout；引擎的 `scripts/snapshot-tree.mjs` 写到 `app/ui-engine/.cache/static-tree.json`（构建中间物，gitignore），Vite 再产 `dist/tree`。测试固定输入放 `tests/fixtures/static-tree.json`。删掉整套 Slot 遗留的界面键生成物（`scripts/keys.py`、`sdk/keys.py`、`src/generated/keys.ts`、根 `keys.json`、CI 的 key index step）：没有 Slot / contribute，也没有消费者。

## 2026-12-06

- **布局描述符**：`slot` 增加 flow / gap / justify / items / scroll，渲染器映射为内联 flex / overflow；SDK 用 `placed()` 挂描述符；ideas 的标签行改成 `row-wrap`，标签上限 8 → 12（ADR-0009）。
- **Dialog 作者 API**：SDK 增加 `Dialog(*children, open=..., label=..., on_close=...)`，落到已有原生 `<dialog>` kind；焦点、Esc、返回焦点交给平台，关闭回 `close` 事件（M3 第一段）。
- **深色主题**：token 层补齐阴影 / 遮罩 / 媒体底；暗色跟随系统（`prefers-color-scheme`），也可用 `:root[data-theme]` 显式覆盖；对话面板、搜索、列表在暗色下保持同一套橄榄墨配色。

## 2026-12-05

- **灵感标签**：ideas 加 `tags`，详情里加 / 删标签；首页多一行标签筛选（点一下筛、再点一下撤），标签进卡片 meta，搜索能命中标签（Idea 闭环第一段）。
- **store `json` 字段**：list / dict 存成 JSON 文本、读回原形；`searchable` 接受 `json`，按序列化文本做子串匹配。
- **SDK 收口**：删除未接线的 `omora.scope/1` / `omora.page/1` 栈（Python `authoring/`、TS `src/sdk/`、`schema/sdk/` 及 6 个测试文件，约 2400 行），明确 `omora.sdk.ui` + `tree_build` 是唯一 authoring 面（ADR-0008）；新增 [authoring](design/authoring.md) 写清两种更新方式、列表选型、事件载荷与数据源。
- **build 页的 `set` 不再静默**：build 回调页上 `handle.set` 传的树会被忽略（第一次记 `ui.page.set-ignored`），ideas 的异步刷新改用 `refresh()`；`page_tree` 会先跑 rebuild 钩子，构建期工具能取到只有钩子的页面。
- **kind settings 契约**：从 `omora.sdk.ui` / `controls` 的 Node 子类生成 `schema/tree/kinds.json` 与 Python / TS 只读表（`scripts/kind_schema.py`，CI `--check` 拦漂移）；构建期与运行时查 settings 的键与 JSON 类型、查 `bind` 只能出现在模板里，只出 `W-TREE-SETTING` / `W-TREE-BIND`，不挡构建（#161，ADR-0007）。
- **`changes` 增量**：`data` op 的 `changes`（insert / update / remove / move）在文档层按消费该 source 的集合声明的 `key` 折叠成全量 `items`；坏 change 只跳过自己，没有全量底记 `E-DATA-BASE` 并整条忽略（#160）。
- **发送端自动降级**：`PageHandle.data(items=…)` 与上一份快照按 key 比对（move 按模拟后的下标发），变化少时只发 `changes`；快照始终存全量，整树 / 重连不受影响。ideas 的置顶现在只发一条 move。
- **跨语言 fixture**：`tree-ops.json` 加第六条 op（data + changes），Python / TS 两侧共同钉住形状。
- **文档纠偏**：README / collection / tree-ops / tree-runtime / runtime-semantics / v1-tree / capabilities 的「changes 未接」改口；TODO 删掉已完成的节点 css 与 data / collection 两条。
- **组件文档**：components / build 的「schema 单一来源仍是建议」「只查 kind 存在性」改口；ADR 目录补 0006 / 0007。
- **节点 css 字段**：`dendro.tree/1` 加可选 `css`（只收声明块，≤ 4096 字符，拒绝花括号 / at-rule / `url()`）；SDK 用 `styled()` 挂声明；渲染器按内容 hash 注入作用域规则、按引用计数装卸；Python / TS 同一诊断码 `E-TREE-CSS`。ideas 详情的长标题用它防撑破（#183，ADR-0006）。

## 2026-11-22

- **ADR 移出引擎目录**：`docs/engine/decisions/` → `docs/decisions/`（跨模块决定不该挂在某个子系统下）；新增 `docs/decisions/README.md`（何时写、状态、编号、谁拍板），`decision-process` 与全部链接同步。
- **Issue 标题治理**：统一成 `type(scope): subject`（与 commit / PR 同一套），22 个存量 issue 一次性改名，规则写进 `docs/design/github.md` §4.1。
- **转义舱规划**：`css` 字段（#183，先做，低风险）、受约束的 `code`（#184，叶子节点 + 窄 API + 信任分级，触发条件写在 issue）。
- **产线排序（ADR-0005）**：实测列表身份按位置漂、置顶出 O(N) 个 setProps；现期改为护栏 → data / collection → 类型检查 → 脏节点，#159 后置并记为已知债。
- **复杂度护栏进 CI**：`sdk/tree_meter.py` 按 build / compose / walk 三阶段计数；节点型页面钉线性上界（`packages/ui/tests/test_complexity.py`），ideas 页钉常数（`packages/ideas/tests/test_page_complexity.py`：50 / 500 条页面树一样大）。
- **data 产线**：`PageHandle.data(source, value=… | items=…)`，revision 按 source 递增；整树 / 重连时 `base.data` 带快照，事件回调里交的数据搭本次回包（#182）。
- **collection 编写端**：SDK 新增 `Collection(source, key, templates)` 与 `bound(node, prop="item.x")`；`tree_build` 把模板子树挂在槽下、bind 写进节点（#182）。
- **集合条目身份与最小步长**：实例节点事件 payload 带 `item`（模板 handler 共享）；data op 的 reconcile 收到最小步长——内容没变的实例不碰 DOM，变化的那条只更新自己的子树（顺带修模板嵌套节点不刷新），位置没变的实例不发宿主 update（#182）。
- **ideas 改数据驱动**：rail / feed 各一个 collection（`ideas.rail` / `ideas.feed`），pin / archive / 筛选只推数据、不再重交页面；页面节点数与条目数无关（#182）。
- **重排的最小移动**：`host.reorder` 批量提交 + LIS 挑出不用动的元素——末条置顶 1 次 `insertBefore`（N=100 / 800 宿主调用数相同），头部插入 0 次移动，删除 0 次移动（#182）。
- **文档**：新增 ADR-0005；wire 补 `item` 与 key 约束；collection / tree-ops / tree-runtime / README / v1-tree / capabilities / testing 同步；修 `collection.md` 指向已删 `engine/updates/data.ts` 的漂移。

## 2026-11-20

- **拆桥：Slot 删除**：TS 侧删除 `dendro.ui/1` 文档运行时、链接期组合、EngineRuntime/DocumentView、启动骨架、Slot 组件 / 契约 / 测试；Python 侧删除 `_slot.py`、`ui.render` / `ui.event` / `ui.snapshot` 与 `omora.sdk.document` 文档运行时；默认入口只走 V1 树。
- **V1 主路径收口**：`ui.tree` 首帧 / 重连、`ui.tree_event` 回差分 ops（表达不了回整树）、`ui.changed` 推异步变化；设备上报在拉树前完成；`?engine=tree` 预览、virtual / dialog 组件预览保留。
- **ops 与数据**：`data` op 文档层（revision 幂等 / 过期诊断）、运行时 `setProps` / `mount` / `unmount` / `replace`；当前 `tree_event` 产线只发前三种，差分表达不了回整树。
- **文档切到 V1 事实来源**：README / AGENTS / ARCHITECTURE、engine 索引、wire、testing、renderer、components、build、layering、项目现状、V1 树、roadmap、TODO 全部改口径；Slot 设计文档标记为历史，ADR / archive / 本日志保留原样。

## 2026-11-18

- **架构定论**：ADR-0004 确立「静态结构 + 最小节点更新」为目标架构，V1 分阶段接管默认入口；ADR-0003 被取代。新增 [项目现状](planning/state-of-project.md)、[V1 树](planning/v1-tree.md)、[决策机制](planning/decision-process.md)；路线图改为现期 / 近期 / 长期 / 展望，TODO 按新阶段重排。
- **文档口径统一**：README / AGENTS / ARCHITECTURE / engine README / migration 对 V1 的定位统一为「目标架构、分阶段接管」；S7 剩余项归为非核心。
- **V1 树契约**：`schema/tree/tree.schema.json` 成为 `dendro.tree/1` 唯一来源；Python/TS 校验、生成类型、共享正负例、CI 漂移检查（#114）。
- **SDK node scope**：`omora.scope/1` 契约；Python/TS 的 Node/Host/Request/Capability/生命周期、move/clone/unmount/dispose；CI 类型与行为测试（#115）。
- **Page/State/When/Bind**：`omora.page/1` 契约；Python/TS Page 层、When 稳定容器、Bind 单向、Action/节点事件；旧 Slot 未接（#117）。
- **Build-time composer**：V1 document + partial `mode:new`、稳定挂载、`E-COLLISION` / `E-PARENT-MISSING` / `E-TREE-CHAIN` 原子诊断；未接 Vite（#116）。
- **Engine runtime mount**：V1 document → host/renderer registry；mount/replace/unmount/dispose、失败回滚；未接 app（#118）。
- **V1 构建产物**：`scripts/static_tree.py` 把系统插件页面升成 V1 输入；Vite 构建期 compose 成每页一份 `dendro.tree/1` 文档 + manifest，落在 `dist/tree/`（ideas 5.4 kB / plugins 10.9 kB）；`scripts/tree_artifacts.py` 用 Python 语义复验产物。运行时尚未接入。
- **V1 集合字段**：`dendro.tree/1` 节点增加 `collection`（`source` / `key` / `select` / `templates`）；模板子树参与身份校验、不可作挂载目标，组合器报 `E-COLLISION` / `E-PARENT-MISSING`。运行期实例化未接。
- **V1 kind 门禁**：`treeKinds` 成为 V1 kind 词表（legacy 词表 + `app` + `page-link`）；构建期组合后逐节点查存在性（含 `collection.templates`），未知 kind 报 `E-TREE-KIND` 并让构建失败。当前四个真实页面全部通过。
- **V1 DOM 运行时**：`TreeRuntime` 接上 DOM 宿主与 `Kind` 适配器——组件不重写，只换协调层。真实 ideas 空态在 jsdom 里挂出 app / 4 条导航 / 页面文案；`collection` 实例化与 `data` op 未接。
- **V1 ops 形状**：`setProps` / `mount` / `unmount` / `replace` / `data` 五种 op、`base`/`document` 版本与 `seq`；Python 序列化与 TS 解析共用 `tree-ops.json`。应用端（原子应用、最小重渲染）未接。
- **V1 产物消费**：`?engine=tree` 读 `/tree/manifest.json` + 页面文档挂载；dev 由 Vite middleware 现算同一批产物，`vite preview` / 部署读 `dist/tree/`。导航仍禁用（静态产物没有 handler）。
- **V1 ops 文档层应用**：`applyOps` 做版本判定、目标预检、路径复制、原子回滚与 `changed`；chain / id / order 校验；模板节点只允许 `setProps`。运行时最小重渲染与 `data` 语义未接。
- **运行时内容更新**：`TreeRuntime.applyOps` 接 `setProps`；只更新目标已挂载节点的 `node` 引用与渲染器，元素复用、兄弟不动；版本 / 原子失败沿用文档层。结构操作与 `data` 未接。
- **运行时语义统一设计**：数据权威（source + revision、实例不进文档）、行为（`on` → dispatch，V1 不做树内规则）、权限（结构只给父子；来源归属与策略在宿主 guard，引擎不判定）、协议（`document / ops / dispatch / diagnostics`）、持久化（引擎不落盘）、失败（批次原子 + 条目隔离）。
- **运行时结构更新**：`applyOps` 接 `mount / unmount`；新子树先建后放，只动目标子树、兄弟引用不变；一次批量禁止嵌套 mount 与同 id 先摘后挂。`replace` 与 `data` 未接。
- **运行时 replace**：`applyOps` 接 `replace`；旧子树摘下、新子树在同一父下按 `order` 放回，id 可换；一次批量只支持一个 replace。`data` 未接。
- **安全例外**：picomatch `GHSA-fc5q-39xc-vjpf` 为 dev-only、无 patched 版本，临时 ignore，2026-12-31 复审（#119）。
- **体量预算分档**：`fileLines` 改为可接受上限（代码 1000 / 测试 1200 / 文档 500、README 与 AGENTS 300），85% 起 `WARN`、120% 才 `FAIL`；警告不挡门禁，阻断才失败；`scripts/tests/test_budget.py` 钉住分档与合并顺序。

## 2026-11-15

- Dendrolink Slot 主会话成为默认入口；启动骨架由 Slot 链接编译；legacy 快照路径删除。
- 运行后来源示例（自动发现 + 热更新，S7.1）落地；S7.2/S7.3 仍未做。

## 2026-11-13

- Slot 文档运行时核心：三张索引、原子 ops、集合模板、data router、标量绑定、session/route。
- EngineRuntime / DocumentView / 权限薄层 / SourceHost / 审计；Slot 文档经薄桥渲染 DOM。

## 2026-11-11

- 灵感页三栏工作台、传统搜索、捕捉工作区（就地展开、录了即存、波形/命名）。
- store 通用化、插件管理器、media/audio/video 拆分、uv workspace 化。

## 2026-11-10

- Python 插件 + TS 渲染引擎的最小闭环：插件 → Slot 节点 → 界面 → 事件 → 插件。
