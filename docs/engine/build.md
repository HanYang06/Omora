# 构建：视图页树 → 每页文档

> 状态：**现状**（2026-12-07）。构建期把 `ui.view` 的页树用引擎 root 拼成每页一份
> `dendro.tree/1` 文档，产物在 `dist/tree/`，由 `?engine=tree` 预览消费。
> 默认主会话不读构建产物：它连 Python 拉 `ui.views / ui.view`。
> 相关：[视图协议](view-protocol.md) · [wire](wire.md) · [ADR-0010](../decisions/0010-engine-owns-root.md)

## 0. 一句话

构建只做两件事：把视图页树拼成文档，把产物放到该在的地方。
**首帧不再预编译**：`index.html` 只有空 `#root`，主会话连接后挂载。

## 1. 输入从哪来

`scripts/static_tree.py` 在空数据下跑系统插件，逐个视图调 `ui.view(name)`，**把 JSON 打到 stdout**：

```text
引擎构建步骤（app/ui-engine/scripts/snapshot-tree.mjs）
  → uv run python scripts/static_tree.py
  → Python: 插件 add_view / build() → ui.view(name) → 页树 root + data 快照
  → stdout（omora.view.build/1）
  → 引擎写到 app/ui-engine/.cache/static-tree.json（构建中间物，gitignore）
```

Python 不往引擎源码树里写文件；写哪里归引擎。测试固定输入在
`app/ui-engine/tests/fixtures/static-tree.json`，是 fixture，不是生产输入。

形状：

```jsonc
{
  "format": "omora.view.build/1",
  "default": "ideas",
  "views": [
    {
      "name": "ideas",
      "title": "灵感",
      "icon": "ideas",
      "route": "/ideas",
      "root": {/* dendro.tree/1 node */},
      "data": { "ideas.feed": { "items": [] } },
    },
  ],
}
```

- id 由逻辑 key 经 blake2b 派生；页树 chain 只在页内相对，构建期由 `contract/rechain` 重算。
- 静态产物不带 handler（`on` 为空）；事件 / 数据属于运行时。

## 2. 构建做什么

```text
vite build
  treeArtifactsPlugin.buildStart
    static-tree.json → 每个 view：
      buildRootDocument(views, view.name)     # 引擎 root + 导航
      rechainPageTree(view.root, PAGE_CHAIN)  # 页树挂进页面容器
      pages / active / data
    → 形状校验 / kind 存在性 / settings warning
    → emitFile
  dist/tree/manifest.json
  dist/tree/pages/<name>.json
```

**为什么按页拆**：每页一份文档各自带骨架、导航与页面内容，按路由取用；单文件大小只跟
单页结构有关，不跟页数有关。

**dev 下也有同一批产物**：`vite dev` 没有 dist，`build/vite-tree-dev.ts` 在 `/tree/`
上按请求现算（输入 mtime / size 变了才重算）。

manifest：

```json
{
  "format": "omora.tree.build/1",
  "default": "ideas",
  "pages": [
    {
      "name": "ideas",
      "title": "灵感",
      "route": "/ideas",
      "file": "tree/pages/ideas.json",
      "hash": "…",
      "nodes": 22
    }
  ]
}
```

## 3. 门禁

| 命令                                           | 查什么                                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm --dir app/ui-engine build`               | 先跑快照，再查页树形状 / kind 是否存在（`E-TREE-KIND`）；settings 只 warning |
| `vite build` 的 `treeArtifactsPlugin`          | 读 `.cache/static-tree.json`，组合每页文档                                   |
| `uv run python scripts/kind_schema.py --check` | kind settings 契约是否与 Python 节点类一致                                   |
| `uv run python scripts/tree_artifacts.py`      | 产物：Python 语义校验（chain / id / order / pages / active）、hash、文件集合 |

分工：构建期只做形状与装配；语义权威仍是 Python，产物落盘后验一遍。

## 4. 还没接的

- 默认主会话不读 `dist/tree`；`dist/tree` 只服务 `?engine=tree` 预览。
- 静态产物没有事件 / 数据；导航在预览里是禁用态。
- settings 的键 / 类型与 `bind` 位置只出 warning（`W-TREE-SETTING` / `W-TREE-BIND`），不挡构建。
- 首帧没有预渲染。
