# ADR-0007：kind settings 契约由 Python 节点类生成

- **状态**：已接受（2026-12-05）
- **决策者**：项目作者 + Lead
- **相关**：[components](../engine/components.md) §3、[build](../engine/build.md)、#161

## 背景

`dendro.tree/1` 的节点 `settings` 一直是 `Record<string, unknown>`：键拼错、值类型不对
都不报，界面只是静默空白。`on` 的 handler id 是构建期现铸的（`tree:<nodeId>:<event>`），
引用不会悬空；真正缺的是 **settings 与 bind 的契约**。

难点不在"写个 schema"，在**源头**：settings 的键名由 Python 作者 API 的字段名决定，
渲染器读的也是同一批键，但两边各写一遍，没有东西拦漂移。

## 决定

1. `omora.sdk.ui` / `omora.sdk.controls` 的 Node 子类是 kind 与 settings 的唯一来源：
   字段名就是键，类型注解就是 JSON 类型（`str` / `bool` / `int` / `float`；认不出的记
   `any`，只查键不查值）。`Collection` 的字段进 `collection` 信封，不算 settings。
2. `scripts/kind_schema.py` 生成三份只读物：`schema/tree/kinds.json`（机器可读契约）、
   `app/sdk/omora/sdk/tree_kinds_generated.py`、`app/ui-engine/src/contract/kinds_generated.ts`。
   CI 用 `--check` 拦漂移。
3. 校验**只出 warning**，不挡构建：
   - `W-TREE-SETTING`：`settings` 的键必须是这个 kind 声明过的，值必须是对应 JSON 类型；
     绑到一个不存在的 settings 也算；
   - `W-TREE-BIND`：`bind` 只能出现在 `collection.templates` 里，路径必须是 `item.<字段>`
     （模板外的绑定运行时不解析）。
4. 引擎内部节点（`app` / `page-link` / `dialog` / `virtual-list` 等）不在表里，不查
   settings——它们的结构由引擎自己产出，插件写不出来。
5. Python 侧在 `Ui` 每次组合文档后检查并写日志（同一 `(code, path)` 只报一次）；
   TS 侧在构建产物时检查，warning 随构建日志 / dev 预览输出。

## 后果

**得到**：

- 键名与值类型错误有稳定码和路径，构建日志、dev 预览、运行时日志都能看到。
- 新增 kind 或字段必须过生成器，Python 与 TS 不再各记一份词表；漂移由 CI 拦。
- 契约文件可 review、可 diff，不藏在两份手写代码里。

**要自己负责**：

- warning 不是门禁：页面不会因为一条拼错的 settings 而构建失败，仍要人看日志。
- 表只覆盖插件能写的 kind；内部节点的 settings 没有契约。
- 渲染器读的键与生成的表仍可能各写一遍（表说 `label`，渲染器读 `lable` 时不会报）。

**风险与缓解**：

- 风险：一条 warning 被忽略成了背景噪音。缓解：只在新增时打一次；等真实页面稳定后
  再评估把"未知键"升成错误。
- 风险：类型注解推导错了（`int | float` 之类），误报。缓解：认不出的类型一律 `any`，
  宁可漏报不误报。

## 被否掉的方案

- **手写 kind 表**：与 Python 类重复，必然漂移；否。
- **以 TS 渲染器为源**：渲染器目前用 `stringProp(node, "x")` 直接读字符串，没有声明处；
  要么先改 38 个组件，要么手写，两者都比生成大。
- **一次生成 TS 类型 + Python 构造器 + 文档表**（components.md §3 的完整目标）：范围太大，
  先把 settings 契约钉住，其余按需推进。

## 验收

- `uv run python scripts/kind_schema.py --check` 进 CI；
- Python / TS 各一组测试钉住 warning 的码与路径；
- 四个真实页面构建零 warning。
