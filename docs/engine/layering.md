# 分层与依赖方向

> 状态：**现状**（2026-12-07）。Slot 时期的分层与 `link/` 链接期组合已删除；
> `contract/shell` 与 `contract/rechain` 供构建期和运行时共用。
> 相关：[engine/README](README.md) · [renderer.md](renderer.md) · [components.md](components.md)

## 0. 一句话

按**依赖方向**分层：契约 → 文档算法 → 组件/渲染 → 应用；构建期 adapter 旁挂。
越底层越不知道上层。

## 1. 当前结构

```text
app/ui-engine/src/
  contract/    协议帧、tree schema 校验/生成类型、root 构造、rechain、RenderStats 类型
  engine/tree/ 文档算法：ops、路径复制、原子回滚、TreeRuntime、集合原语
  components/  Kind 实现（24 个可写 + app / page-link / virtual-list）、注册表、图标
  renderer/    Kind / RenderContext 类型、事件解析、通用 DOM 协调器（组件单测）
  app/         入口 / 连接 / 日志 / 设备上报 / 视图会话 / V1 宿主与渲染适配 / 预览
  build/       Vite 插件：视图页树 → 每页文档与 /tree/ 产物（dev 与 build）
  platform/    media / capture / search 等宿主工具
  styles/      CSS

app/ui-engine/.cache/ static-tree.json（引擎构建中间物，gitignore；不进 src）
```

## 2. 依赖规则

只允许箭头方向：`contract → engine → components → app`；
`build` 是构建期 adapter（只依赖 contract），不被运行时依赖；
`platform` 是宿主工具旁支（只依赖 contract）。

| 层             | 可以依赖                                   | 禁止                                               |
| -------------- | ------------------------------------------ | -------------------------------------------------- |
| `contract/`    | 无（纯类型 / 纯函数）                      | DOM、engine、components、app                       |
| `engine/tree/` | contract                                   | DOM、components、app                               |
| `components/`  | contract、renderer 类型、platform 只读工具 | engine、app、DOM 状态（只在 create 里用）          |
| `renderer/`    | contract                                   | engine、components、app                            |
| `app/`         | 全部（组合根）                             | 被下层反向 import                                  |
| `build/`       | contract                                   | app、engine、components、platform；被运行时 import |
| `platform/`    | contract、platform 内部                    | renderer、components、engine、app、build           |

## 3. 已知边界

- `app/tree/` 是唯一同时依赖 engine 与 components 的组合层：
  `view_session`（连 Python）、`view_updates`（更新 → 内部 ops）、`tree_host` / `tree_renderer`。
- `contract/shell` 只产 root 文档，不碰 DOM；`contract/rechain` 只重算 chain。
- `build/` 不依赖 app / engine / components：读视图输入，用 contract 产文档。
- `components/` 的 DOM 协调器（`renderer/renderer.ts`）只给组件单测，生产路径不参与；
  暂留作测试替身，V1 路径走 `app/tree/` 的适配。

## 4. 历史

- Slot 的 `engine/document` / `updates` / `collections` / `host`、`link` 编译器、
  启动骨架、Slot 桥与 Slot 注册表已删除；
- `link/tree_compose`、`build/tree/index`、`app/tree/live` 随视图协议删除；
- 删除过程见 [migration.md](migration.md)、[ADR-0010](../decisions/0010-engine-owns-root.md)
  与 [changelog](../changelog.md)。

## 5. 非目标

- 不做一次性大搬家；不为了目录好看改行为。
- 不把组件塞回 renderer；不把构建期装配塞进运行时。
- 不把 `app/ui-engine` 拆成多个包，除非 engine / desktop 边界稳定。

## 6. 待定

- `Kind` 契约最终放 `renderer/types` 还是 `contract`；
- `platform/` 与 app 的边界（媒体 / 捕获是否算宿主能力）；
- 视图协议与构建 adapter 的契约是否单独成文。
