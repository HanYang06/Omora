# 引擎内部 ops

> 状态：**现状**（2026-12-07）。ops 是引擎内部补丁，不再上线；producer 是宿主把
> 页树 / 节点 / 数据更新映射成的 `replace / mount / data`。线上协议见
> [视图协议](view-protocol.md)。相关：[tree-runtime](tree-runtime.md) · [apply.ts](../../app/ui-engine/src/engine/tree/apply.ts)

## 0. 一句话

ops 是“按 id 改一份已存在的 `dendro.tree/1` 文档”的原子批量：不重链、不整棵替换，
只带被改的节点与数据；一次批量一个版本，要么全成，要么全不成。

## 1. 形状

```jsonc
{
  "kind": "ops",
  "document": 8,
  "base": 7,
  "seq": 42,
  "ops": [
    { "op": "setProps", "id": "…", "props": { "text": "新入口" } },
    { "op": "mount", "parent": "…", "node": { /* dendro.tree/1 node */ } },
    { "op": "unmount", "id": "…" },
    { "op": "replace", "id": "…", "node": { /* 新子树 */ } },
    { "op": "data", "source": "ideas.feed", "revision": 6, "items": [ /* … */ ] }
  ]
}
```

五种 op：

| op         | 载荷                                                   | 语义                                                                                       |
| ---------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `setProps` | `id` + `props`                                         | 浅合并进节点的 `settings`；未提到的键保留                                                  |
| `mount`    | `parent` + `node`                                      | 挂到父节点 layout；位置由 `node.order` 决定（同级 order 唯一）                             |
| `unmount`  | `id`                                                   | 摘掉整棵子树；根不能卸                                                                     |
| `replace`  | `id` + `node`                                          | 原位替换；id 可换，chain 由应用端按父链校验                                                |
| `data`     | `source` + `revision` + `value` / `items` / `changes` | 纯数据；写 `data[source] = {revision, value \| items}`（`changes` 先折叠成全量），不改结构 |

- 空 ops 合法：不改结构，但仍推进版本。
- 节点载荷仍是完整 `dendro.tree/1` node（带 chain）。

## 2. 谁产 ops

宿主把一批更新映射成 ops，**不是插件**：

| 线上更新                 | 引擎产出                                             |
| ------------------------ | ---------------------------------------------------- |
| `tree`（页树）          | 页面容器子树的 `replace`（空则 `mount`）+ data ops |
| `node`（节点）          | 目标节点的 `replace`（父链 / order 由引擎重算）     |
| `data`（数据）          | 一条 `data` op；revision 由引擎自增                 |

- 页树 / 节点里的 chain 只写相对值；引擎挂载时重算。
- 一批里最多一个 `replace`：多个节点更新按条拆批，逐条原子。
- 找不到目标 → 宿主重拉 `ui.view`，不把半截文档留给下一批。

## 3. 版本与失败

- `base` 必须等于当前文档版本，`document = base + 1`，否则 `E-VERSION`，整批不生效。
- 任一 op 失败 → 整批不生效、原文档与 DOM 不变；调用方请求整页兜底。
- 形状错误 `E-PAYLOAD`，诊断带 JSON Pointer，按 (path, code, message) 排序。
- 应用端在**路径复制**的文档上做：只复制被触碰节点的祖先，未触碰兄弟保持原引用；
  DOM 只 patch 被触碰的子树根。

## 4. 已落

- `applyOps`：版本判定、目标预检、路径复制、原子回滚、`changed`。
- 结构校验：mount / replace 的 chain 由目标父链推出；id 不冲突；同级 order 唯一；
  replace 不改 order、根不能做结构操作。
- 模板边界：`collection.templates` 里的节点可 `setProps`，不能 mount / unmount / replace。
- `data` 文档层：revision 相等幂等、更小过期（`E-DATA-STALE`）、更大才写；
  `changes` 先按 key 折叠成全量；坏 change 跳过自己。
- 运行时：`setProps` 只换节点引用并 update 渲染器；`mount / unmount` 只动目标子树；
  `replace` 同父下原位替换；一次批量最多一个 replace。
- 集合 reconcile：数据只改文档，实例按 key 定向更新；未变条目不碰 DOM。

## 5. 还没做

- 节点更新目前用整棵子树 `replace`；真正的最小 DOM diff 可在引擎内部加，不改线上形状。
- 嵌套集合与窗口化之上的数据消费（见 [collection](collection.md) §8）。
- 权限 / 审计：不在引擎，归宿主策略。
