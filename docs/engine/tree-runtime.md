# 视图运行时：root、TreeRuntime 与 DOM 宿主

> 状态：**现状**（2026-12-07）。默认入口是引擎持有 root 的视图主会话；
> `ui.views / ui.view / ui.event / ui.changed` 已接。协议见 [view-protocol](view-protocol.md)。
> 相关：[build](build.md) · [wire](wire.md) · [tree-ops](tree-ops.md)

## 0. 一句话

root 在引擎；页树挂进页面容器；事件回一批更新，运行时按 id 建 / 更新 / 卸节点。

## 1. 分层

```text
contract/shell.ts         引擎 root：app + 导航 + 主区 + 页面容器（纯文档构造）
contract/rechain.ts       页树 chain 重算（相对 → 绝对）
        ↓
app/tree/view_session.ts  连 Python：ui.views / ui.view / ui.event / ui.changed
app/tree/view_updates.ts  更新 → 内部 ops（replace / mount / data）
        ↓
engine/tree/TreeRuntime   按 id / chain / order 建树、复用、回滚；不知道 DOM
        ↓
app/tree/tree_host.ts     mount / update / unmount → 元素插入、重排、摘除
        ↓
app/tree/tree_renderer.ts V1 节点 → Kind.create / update / destroy
        ↓
components/*              DOM 组件
```

- root / rechain 放 `contract/`，构建期与运行期共用，且不违反 build → app/engine 的依赖方向。
- 适配器放 `app/tree/`：同时依赖 engine 与 components，只有组合根允许。

## 2. root 与挂载

```text
app
├── column(nav)     page-link × N；active / 点击走本地 handler engine:nav:<name>
└── column(main)
    └── column(page)  ← 一页内容整棵挂在这里
```

- id / chain / order 由 `contract/shell.ts` 生成；导航来自 `ui.views`。
- 页树根 chain 是相对值，`rechainPageTree` 补页面容器前缀；collection.templates 一起重链。
- 切页 = 换页面容器子树；导航 active 用 `setProps` 更新；不经过 Python 事件。

## 3. 三种更新怎么落

| 更新   | 引擎动作                                                                 |
| ------ | ------------------------------------------------------------------------ |
| `tree` | 页面容器空则 `mount`，否则 `replace` 子树的根；带 data 快照一起提交       |
| `node` | 按本地 id 找已挂节点，`replace` 那棵子树；找不到 → 重拉整页              |
| `data` | 写 `document.data[source]`；运行时按 key reconcile 集合实例              |

- 每个 update 一条 ops 批；多个 node 更新按条拆批，逐条原子。
- ops 的版本 / 原子 / 路径复制 / 回滚见 [tree-ops](tree-ops.md)。
- `data` 不产生结构补丁：集合实例按 key 定向更新；未变条目不碰 DOM。

## 4. 已验证

- `tests/app/tree/view_root.test.ts`：root 形状、导航、稳定 id。
- `tests/app/tree/view_updates.test.ts`：页树挂载、节点只换目标子树、数据展开、找不到节点。
- `tests/app/tree/view_session.test.ts`：启动 / 切页 / 事件 / `ui.changed` / 非当前页丢弃。
- `tests/app/tree/tree_document.test.ts`：真实 views 输入 → 文档 → DOM。
- `app/boot/tests/test_loop.py`：真 socket 走 `views → view → event → updates → data`。

## 5. 入口与还没接的

- **默认入口**：`ViewSession` 连 Python，先 `ui.views` 再 `ui.view(default)`；
  首帧前跑一次设备上报（`reportDevicesOnce`）。
- `?engine=tree`：读 `dist/tree/` 产物预览；`?engine=virtual` / `dialog` 是组件预览。
- 还没接：多区域 / 具名 slot、运行后 / 远程来源、树内规则、权限 / 审计。
- 节点更新目前整棵子树 `replace`；大容器的最小 diff 等实测需求。
- Electron 实机视觉走查未做。
