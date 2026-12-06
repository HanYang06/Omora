# ADR-0009：布局描述符扩展 `slot`，只映射 CSS

- **状态**：已接受（2026-12-06）
- **决策者**：项目作者 + Lead
- **相关**：[components](../engine/components.md) §5、[renderer](../engine/renderer.md)、[capabilities](../planning/engine-capabilities.md) M2、#163

## 背景

V1 的 `slot` 原来只有 `size` / `align` / `span`：内联尺寸、`align-self`、网格占位。
需要换行、间距、主轴分布、滚动时，只能改 kind 的 CSS 或者放弃。标签功能就是第一个
疼点：标签行会横向溢出，只能先按 8 个截断。

目标不是做一套布局引擎，而是让页面能声明"这一格怎么排"，然后落到 CSS。

## 决定

1. **扩展 `slot`**（不新增节点字段），加五个描述符：
   - `flow`: `row` / `column` / `row-wrap` / `column-wrap` → `display:flex` + 方向 + 换行；
   - `gap`: 数字按 px、字符串原样（可以写 `var(--s2)`）；
   - `justify`: start / center / end / between / around → `justify-content`；
   - `items`: start / center / end / stretch / baseline → `align-items`；
   - `scroll`: x / y / both → `overflow:auto`，并放开对应轴的 min-size。
2. `slot` 的语义明确成"**这一格**"：自己在父里的位置（size / align / span）+ 自己内部
   怎么排孩子（flow / gap / justify / items / scroll）。不新增 `box` 之类的第二概念。
3. 作者入口 `omora.sdk.node_layout.placed(node, ...)`：和 `styled()` / `bound()` 一样，
   在节点上挂描述符，`tree_build` 写进 V1 的 `slot`。枚举在作者侧先挡一次。
4. 渲染器只在元素上写内联样式；**不自研布局算法**，也不引 `yoga-layout` 一类 WASM。
5. 第一期不包含 grid 模板（`grid-template-columns`）：等仪表盘 / 瀑布流真实需求出现，
   按 [capabilities](../planning/engine-capabilities.md) 的规则单独评估。

## 后果

**得到**：标签行可以 `flow: row-wrap` 自然换行；页面声明间距 / 主轴分布 / 滚动不用改
kind；描述词有 schema、类型和两侧校验。

**要自己负责**：`slot` 现在管两层语义（自己在父里的位置 + 内部排孩子），读节点时要记得；
内联样式会覆盖 kind 的 CSS 默认值（这正是它的用途，但也会盖掉组件的精细默认）；
`scroll` 需要配合尺寸/父容器才会真正滚，引擎不替作者算高度。

**风险与缓解**：描述词与 CSS 的映射是手写的，新增 kind 可能自带布局假设；先只提供
五个词、按真实页面验收，不预置更多。

## 被否掉的方案

- **新增 `box` 节点字段**：多一个概念、多一套校验与 diff 处理，收益只是命名更干净。
- **让 kind 自己加布局 props**：每个容器组件重复实现换行 / 间距，和"不自研布局"冲突。
- **gridstack / muuri / yoga-layout**：现在没有仪表盘或瀑布流需求，先不引。
- **做成通用 style 字符串**：等于开放 CSS，作用域、安全、评审都会失控（`css` 字段有限的
  声明块是另一个逃生舱，用途不同）。

## 验收

- `schema/tree/tree.schema.json` 的 placement 扩展，Python / TS 生成物同步；
- TS 渲染器把五个描述符落到内联样式，Python / TS 各有行为测试；
- ideas 的标签行（首页 + 详情）用 `flow=row-wrap`，标签上限从 8 提到 12；
- 全量门禁绿。
