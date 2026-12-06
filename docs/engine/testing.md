# 测试：分层、命令与覆盖范围

> 状态：**现状**（2026-12-07）。**测试证明行为，不证明类型 / 非空 / 覆盖率数字**。
> 相关：[视图协议](view-protocol.md) · [运行时](tree-runtime.md) · [CI](../design/ci.md)

## 1. 三层

| 层         | 证明什么                                                    | 位置                                  |
| ---------- | ----------------------------------------------------------- | ------------------------------------- |
| Python     | 内核 / 插件 / SDK / socket 端到端                            | 各 package 的 `tests/`、`app/*/tests` |
| TS 单元    | 视图服务、更新应用、构建产物、组件 DOM 行为                  | `app/ui-engine/tests/`                |
| Playwright | 真浏览器里的 V1 树预览、虚拟列表、原生 dialog、a11y           | `app/ui-engine/tests/visual/`         |

当前收集：Python **440** 条；TS `vitest` **487** 条；Playwright **4** 条
（tree 预览 + a11y、virtual、dialog；默认主会话要连 Python，不在浏览器测试里跑）。

## 2. 本地命令

```bash
uv sync
pnpm install

uv run ruff check .
uv run ruff format --check .
uv run pytest --cov=app --cov=packages --cov-report=term-missing
uv run mypy -p omora.cli -p omora.core -p omora.sdk
uv run mypy -m omora.store -m omora.manager -m omora.media -m omora.ui \
  -m omora.audio -m omora.video -m omora.ideas -m omora.projects \
  -m omora.requirements -m omora.net
uv run mypy app/boot/__init__.py app/main.py app/boot/tests app/core/tests app/sdk/tests \
  packages/audio/tests packages/ideas/tests packages/manager/tests packages/media/tests \
  packages/net/tests packages/store/tests packages/ui/tests packages/video/tests

pnpm exec eslint app/ui-engine/src app/ui-engine/shell/main.cjs
pnpm exec prettier --check .
pnpm --dir app/ui-engine exec tsc --noEmit
pnpm --dir app/ui-engine exec vitest run --coverage --configLoader runner
pnpm --dir app/ui-engine exec playwright test

uv run python scripts/static_tree.py --check
pnpm --dir app/ui-engine build
uv run python scripts/tree_artifacts.py
```

覆盖率地板：Python 95%（当前 96.9%）；TS 见 `vite.config.ts` 的 `test.coverage.thresholds`。
Playwright 本地默认用系统 Edge；CI 用 Playwright Chromium 并跳过像素比对，DOM 与 axe 照跑。

## 3. 钉住什么（按层）

### 3.1 视图协议与更新（`tests/app/tree/`）

- `view_root.test.ts`：root 形状、导航、稳定 id。
- `view_updates.test.ts`：页树挂载 / 节点 replace / 数据展开 / 找不到节点。
- `view_session.test.ts`：启动、切页、`ui.event`、`ui.changed`、非当前页丢弃。
- `tree_document.test.ts`：真实 `static-tree.json`（视图页树）→ 文档 → DOM。

### 3.2 运行时与 ops（`tests/engine/tree/`）

- `apply.test.ts`：版本 / 原子 / 路径复制 / chain / id / order / data。
- `runtime.test.ts` / `replace.test.ts` / `runtime_ops.test.ts`：mount / replace /
  unmount / setProps 的最小 patch、失败回滚、元素复用。
- `collection.test.ts` / `runtime_collections.test.ts`：keyed reconcile、LIS 重排、
  未变条目一个 DOM 调用都不发。
- `tree_collection.test.ts`：N=100 与 N=800 的更新数相同。

### 3.3 构建（`tests/build/`）

- `artifacts.test.ts`：视图页树 → 每页文档、manifest、kind 检查、settings warning、失败不产半套。
- `vite-tree*.test.ts`：dev / build 产物同形。
- Python `scripts/tests/test_static_tree.py`：输入格式与提交物一致；
  `tree_artifacts.py`：产物按 Python 语义再验一遍。

### 3.4 组件（`tests/components/`）

全部 `Kind` 的 DOM 行为：标签 / class / 属性、事件 handler id、销毁清理；
虚拟列表窗口化、原生 dialog 模态与 Esc、音频 / 视频捕获（含设备与上传规则）。

### 3.5 Python

- 内核 / SDK：插件生命周期、view / data / event 协议、协议帧。
- 插件：每个系统插件的行为（ideas 的捕捉 / 搜索 / 详情 / 标签、manager 设置页、媒体通道等）。
- socket 端到端（`app/boot/tests/test_loop.py`）：真内核 + 真插件 + 真 WS 连接，
  走 `ui.views / ui.view / ui.event`、媒体 HTTP 通道与 manager 开关。

## 4. 不变量（继续钉）

- 同一份输入 → 同一份文档（compose 确定性）。
- ops 原子：任一失败整批不生效，旧文档与 DOM 不变。
- 最小更新：未触碰的兄弟保持原引用，DOM 元素复用。
- 幂等：同 revision 的 data op、重复到达的 ops 是 no-op。
- 失败不静默：诊断带 code / path / message。
- 事件 → DOM 的工作量不随总节点数增长：节点型页面按 build 计数钉线性上界；
  数据型页面由 `packages/ideas/tests/test_page_complexity.py` 钉常数。
