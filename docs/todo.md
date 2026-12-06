# TODO

> 当前未完成的工作队列。开工前先读；完成一项就从这里删掉，并把结果写进 [changelog](changelog.md)。方向在 [路线图](roadmap.md)，不在这里。
>
> 每个条目必须有 `owner:` 和 `next:`；CI 用 `scripts/todo.py` 检查格式。已完成项不要留在这里。

## Now

- [ ] **文档收口** — owner: engine — next: 把 `engine/tree-runtime`、`engine/testing`、`roadmap`、`engine-capabilities` 的旧 V1 树 / ops / base+partials 口径改成视图协议；`docs_links` 全过。
- [ ] **删除测试用 DomRenderer** — owner: engine — next: 把组件单测从 `renderer/renderer.ts` 改走 V1 渲染器，然后删第二套协调层；零消费者 kind / Page / i18n / css / stryker 已在 2026-12-07 删除。
- [ ] **删 `Page`** — owner: engine — next: `view()` 直接返回 Node；ideas / manager / 占位页改掉 `Page`；删 `Page` 类与 `page_tree` 兼容。

## Next

- [ ] **节点更新粒度** — owner: engine — next: 只在实测“大容器改一个字段会重建整棵 DOM”后，给引擎内部 `node` 更新加子树 diff；线上形状不变。
- [ ] **绑定值运行时类型检查** — owner: engine — next: collection 实例化时按 kind 契约查 `bind` 出来的值；数据是动态的，只有这里能拦到真错。
- [ ] **多区域 / 一个插件多棵树** — owner: engine — next: 有真实页面需要时再加具名 `slot`；现在一页一个内容根。
- [ ] **权限 / 审计接 V1** — owner: engine — next: 宿主策略检查点；引擎不判定权限，页面差异归插件树结构。
- [ ] **远程 / 运行后来源** — owner: engine — next: 来源注册 / 热更新 / 媒体登记；先定来源账本形状。
- [ ] **Idea 闭环** — owner: ideas — next: 灵感 ↔ 灵感 / 项目的关联、转写进搜索。
- [ ] **Project 闭环** — owner: projects — next: 建项目、关联灵感 / 需求、状态推进、归档复盘。
- [ ] **0.2 前置** — owner: lead — next: 引擎 0.1 收口后再排：schema 冻结、迁移 runner、一条真实迁移、打包与 release notes。

## Blocked

- [ ] **picomatch `GHSA-fc5q-39xc-vjpf` 复审** — owner: lead — next: 2026-12-31 前检查是否有修复版本，删除 `pnpm-workspace.yaml` 的 `auditConfig.ignoreGhsas`。
- [ ] **5 个 moderate advisory** — owner: lead — next: 评估 `qs` / `minimatch` 的升级或 override，不阻塞 high 门禁，但不能长期放着。
