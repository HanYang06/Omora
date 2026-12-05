# ADR-0008：退役未接线的 scope / page 栈

- **状态**：已接受（2026-12-05）
- **决策者**：项目作者 + Lead
- **相关**：[ADR-0004](0004-static-tree-minimal-updates.md)、[components](../engine/components.md)、[v1-tree](../planning/v1-tree.md)、#115 / #117

## 背景

V1 设计期实现过一套 `omora.scope/1` + `omora.page/1`：retained 节点、显式
mount/invalidate、When/Bind/Action、host / request / capability。Python 在
`app/sdk/omora/sdk/authoring/`，TS 在 `app/ui-engine/src/sdk/`，契约在 `schema/sdk/`，
两边都有测试。

拆桥之后真正跑起来的 authoring 面是另一套：`omora.sdk.ui` 的不可变节点 +
`Page(content, meta)` + `PageHandle.set / refresh / data`，由 `tree_build` 编译成
`dendro.tree/1`，事件后整页重建再差分。这套没有单独的"SDK 契约"，但四个页面和
所有插件都用它。

两套并存、文档把两套都写成已落，代价是：新人（包括半年后的作者）按文档会摸到不
接线的那套；它占着 schema、测试与 CI 时间；`tree_build` 还自称"迁移桥，不是归宿"，
暗示将来要换一套，却没人说得清换成什么。

## 决定

1. `omora.sdk.ui`（节点构造器 + Page）+ `PageHandle` + `Collection` / `data` +
   `tree_build` 是**唯一的 authoring 面**，长期保留；`tree_build` 是编译器，
   不是临时桥。
2. 删除 `app/sdk/omora/sdk/authoring/`、`app/ui-engine/src/sdk/`、`schema/sdk/`
   及对应测试。历史留在本 ADR、changelog 与 git 里。
3. 文档口径同步：AGENTS / README / ARCHITECTURE 的 `schema/` 行、layering、
   v1-tree 不再把 `omora.scope/1` / `omora.page/1` 写成已落；新增
   [authoring](../design/authoring.md) 描述现行范式。
4. 若将来要 When / Bind 这类声明式能力，对着 `dendro.tree/1` 重新设计，不复活
   这套按 retained 节点写的实现。

## 后果

**得到**：一套 authoring 面、一份文档；删掉约 2400 行不被产品引用的代码与 6 个
测试文件；`tree_build` 的身份明确。

**要自己负责**：When / Bind / Action 的声明式语义暂时没有——现在用 Python 的 `if`
与 collection 的 `bind` 代替；将来补是重新设计，不是接线。

**风险与缓解**：删掉的代码有测试、没有产品调用，删除不影响运行路径；回滚就是
revert 本 PR。`schema/sdk` 的契约编号不复用。

## 被否掉的方案

- **保留并标记"未接线"**：文档要同时解释两套，读者仍会走错；第二实现没有到期日，
  违反项目规则。
- **接线到产品**：要把 `ui.Node` 与 `scope.Node` 统一、把 retained 模型接进 tree
  运行时，成本高于重写，且与"整页重建 + 差分"已落路径冲突。
- **只删 TS 留 Python（或反之）**：半套更没人看得懂。

## 验收

- `app/sdk`、`app/ui-engine/src`、`schema/` 里不再有 scope / page 栈；
- 全量门禁绿；四个页面与 `omora dev` 行为不变；
- `docs/design/authoring.md` 能让人只读一页就写出一个带事件和数据源的插件页面。
