# ADR-0010：root 归引擎，插件只交页树

- **状态**：已接受（2026-12-07）
- **决策者**：项目作者 + Lead
- **相关**：[ADR-0004](0004-static-tree-minimal-updates.md)（目标不变）、[ADR-0005](0005-data-collection-before-dirty-nodes.md)、[视图协议](../engine/view-protocol.md)、[authoring](../design/authoring.md)

## 背景

ADR-0004 定的是“静态结构 + 最小节点更新”，但实现把 root 和 diff 都放到了 Python：

- Python 每次 `ui.tree` 产出 base（app + 导航 + 主区 + 页面容器）+ 局部树；
- TS 组合后再挂载；
- 事件后 Python 又 compose 一份完整文档，做 diff，回 `ops`；
- 客户端维护 `base / document / seq`，重连 / 漏帧就回整树。

这套能跑，但 root 名义上属于树，实际由 Python 每次重建；diff 也在 Python。生产者的
状态被拖进“共享文档”，插件越多、页越多越重。作者面还漏出 `Page` / `PageHandle` /
`base` / `partial` / `ops` 这些引擎词。

## 决定

1. **引擎持有 root**：app / 导航 / 主区 / 页面容器由引擎生成，id / chain / order 由引擎算。
2. **插件只登记视图**：`ui.add_view(ctx, name, title, build, icon=...)`；`build()` 返回
   一页的 Node 树（或旧 `Page`，引擎取 `.content`）。插件不持有页面 / root。
3. **线上只有三种更新 + 一次事件**：
   - 页树 `{kind:"tree", root, data?}`（首次 / 整页，少用）；
   - 节点 `{kind:"node", id, root}`（换一棵子树，次常用）；
   - 数据 `{kind:"data", source, items | value}`（最常用）；
   - `ui.event` 回一批 `updates`，`ui.changed` 推同一形状；`ui.views` / `ui.view` 拉列表与页树。
4. **ops 退回引擎内部**：`applyOps` 仍是运行时补丁机制，但 producer 从 Python 变成引擎自己；
   线上不再有 `base / document / seq`，也不再有 Python `tree_diff`。
5. **作者面收成四个词**：页、节点、数据、事件；三个动词 `data / update / refresh`。
   `Data / For` + `item.title` 替代 `Collection / bound / source / key / templates`。
6. **构建期同源**：`static_tree` 输出 `omora.view.build/1` 的视图页树；artifact 用
   `contract/shell` 生成每页文档，不再 base+partials 链接期组合。

## 后果

**得到**：

- 插件无状态：重建、重连、重发页树即可；不需要跟客户端共享文档版本。
- Python 侧删掉 `base / compose / diff / ops / version`；运行时只剩“产页树 + 报数据”。
- 作者 API 只剩节点 / 数据 / 事件 / 三个动词；引擎内部怎么改不透露给插件。
- 构建期与运行期用同一套 root 生成 / rechain 规则。

**要自己负责**：

- 引擎要维护当前视图、页面容器、导航 active、handler 归属与最近几代宽限。
- 页树 `chain` 由插件写相对值、引擎挂载时重算；插件不能假设绝对位置。
- 数据源命名建议带视图前缀（`ideas.feed`），异步推送按前缀找视图。
- 旧 `PageHandle / ui.tree / ui.tree_event` 已删除；未迁的调用要改。

**风险与缓解**：

- 风险：整页 `tree` 更新会重建页面子树。缓解：常用路径是 data / node；整页是首次与兜底。
- 风险：切页 / 重建时 handler 代际错位。缓解：保留最近三代 handler，未知 handler 才失败。
- 风险：插件仍持有旧 `Page` 对象。缓解：`add_view` 接受 `Page` 并取 content；下一步删 `Page`。

## 被否掉的方案

- **继续 base + partials + Python ops**：就是当前问题的来源；root / diff 都在错误的进程。
- **Python 发完整文档**：把 root 更彻底地交给 Python，和“引擎持有 root”相反。
- **节点级增量由插件直接发 ops**：需要跨进程共享文档状态，丢帧 / 重连代价高；局部树 / 数据快照是幂等的。
- **引入第二个运行时 / 版本号**：两端同版发布，问题重发即可；不为此加版本协商。

## 触发条件

- 需要多区域 / 一个插件多棵树时，再加具名 `slot`，不预埋。
- 需要真正的最小 DOM diff 时，在引擎内部给 `node` 更新加子树 diff；不改线上形状。
