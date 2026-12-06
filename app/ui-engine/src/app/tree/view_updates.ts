/**
 * 把插件交来的页树 / 节点 / 数据落到已挂载的 root 上。
 *
 * 这里不写 diff：页树 → 换页面容器的子树；节点 → 换那棵子树；数据 → 现有 data op。
 * 三条都走 `TreeRuntime.applyOps`，版本 / 原子 / 回滚仍然由运行时负责。
 *
 * 页树里的 chain 只在页内相对（根 chain = 根 id）；挂载时统一补上页面容器的前缀。
 * 插件不需要知道 root 的任何 id。
 */

import type { Node } from "../../contract/tree_generated";
import { validateTree } from "../../contract/tree";
import {
  dataPayload,
  type UpdateBatch,
  type ViewData,
  type ViewInfo,
  type ViewTree,
} from "../../contract/view";
import type { WireOp } from "../../engine/tree/ops";
import type { TreeRuntime } from "../../engine/tree/runtime";
import { MAIN_ID, NAV_ID, PAGE_ID, ROOT_ID, navActiveOps } from "./root";

/** 引擎自己的节点不接受插件更新；否则页面容器会被换掉。 */
const ENGINE_IDS: ReadonlySet<string> = new Set([ROOT_ID, NAV_ID, MAIN_ID, PAGE_ID]);

/** 一条更新找不到目标：会话据此重拉整页。 */
export class MissingTargetError extends Error {
  readonly id: string;

  constructor(id: string) {
    super("找不到节点: " + id);
    this.name = "MissingTargetError";
    this.id = id;
  }
}

/** 跨批次保留的引擎状态：数据源 revision 与 ops seq 都只活在这里。 */
export interface UpdateState {
  readonly revisions: Map<string, number>;
  seq: number;
}

export function newUpdateState(): UpdateState {
  return { revisions: new Map(), seq: 0 };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateNode(root: Node): void {
  const diagnostics = validateTree(root, "node");
  const first = diagnostics[0];
  if (first !== undefined) {
    throw new Error("页树形状不合法: " + first.path + " " + first.message);
  }
}

/** 按 id 重算整棵页树的 chain；collection.templates 也要跟着父链走。 */
function rechain(node: Node, parentChain: string, order: number | undefined = undefined): Node {
  const chain = parentChain + "." + node.id;
  const layout = node.layout.map((child) => rechain(child, chain));
  let collection = node.collection;
  if (collection?.templates !== undefined) {
    const templates: Record<string, Node> = {};
    for (const [name, template] of Object.entries(collection.templates)) {
      templates[name] = rechain(template, chain);
    }
    collection = { ...collection, templates };
  }
  return {
    ...node,
    chain,
    order: order === undefined ? node.order : order,
    layout,
    ...(collection === undefined ? {} : { collection }),
  };
}

interface Located {
  node: Node;
  parent: Node | null;
}

/** 只在已挂载的 layout 里找；collection.templates 不是 live 节点。 */
function locate(root: Node, id: string): Located | null {
  if (root.id === id) {
    return { node: root, parent: null };
  }
  for (const child of root.layout) {
    if (child.id === id) {
      return { node: child, parent: root };
    }
    const found = locate(child, id);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

function pageContainer(runtime: TreeRuntime): Node {
  const document = runtime.document;
  if (document === null) {
    throw new Error("树还没挂载");
  }
  const found = locate(document.root, PAGE_ID);
  if (found === null) {
    throw new Error("root 里没有页面容器");
  }
  return found.node;
}

function storedRevision(runtime: TreeRuntime, source: string): number {
  const entry = runtime.document?.data[source];
  if (!isRecord(entry) || typeof entry.revision !== "number") {
    return 0;
  }
  return entry.revision;
}

/** revision 只由引擎涨：线上不带版本号。 */
function nextRevision(runtime: TreeRuntime, source: string, state: UpdateState): number {
  const next = Math.max(storedRevision(runtime, source), state.revisions.get(source) ?? 0) + 1;
  state.revisions.set(source, next);
  return next;
}

function dataOps(
  runtime: TreeRuntime,
  data: Record<string, ViewData>,
  state: UpdateState,
): WireOp[] {
  return Object.keys(data)
    .sort((left, right) => left.localeCompare(right))
    .map((source): WireOp => {
      const snapshot = data[source];
      if (snapshot === undefined) {
        throw new Error("数据源不存在: " + source);
      }
      return {
        op: "data",
        source,
        revision: nextRevision(runtime, source, state),
        ...dataPayload(snapshot),
      };
    });
}

/** 页树 → 换页面容器那一棵（空容器则 mount），再带上页面数据快照。 */
function pageContentOps(
  runtime: TreeRuntime,
  tree: ViewTree | { root: Node; data?: Record<string, ViewData> },
  state: UpdateState,
): WireOp[] {
  validateNode(tree.root);
  const container = pageContainer(runtime);
  const child = container.layout[0];
  const order = child === undefined ? 10 : child.order;
  const node = rechain(tree.root, container.chain, order);
  const op: WireOp =
    child === undefined
      ? { op: "mount", parent: PAGE_ID, node }
      : { op: "replace", id: child.id, node };
  return [op, ...dataOps(runtime, tree.data ?? {}, state)];
}

function now(
  documentVersion: number,
  state: UpdateState,
): { base: number; document: number; seq: number } {
  const seq = state.seq;
  state.seq += 1;
  return { base: documentVersion, document: documentVersion + 1, seq };
}

/** 一批 ops 一次提交；失败抛出，调用方决定重拉整页还是保留旧树。 */
export function applyOpsBatch(
  runtime: TreeRuntime,
  ops: readonly WireOp[],
  state: UpdateState,
): void {
  if (ops.length === 0) {
    return;
  }
  const document = runtime.document;
  if (document === null) {
    throw new Error("树还没挂载");
  }
  const version = now(document.version, state);
  const result = runtime.applyOps({
    kind: "ops",
    document: version.document,
    base: version.base,
    seq: version.seq,
    ops: [...ops],
  });
  if (!result.ok) {
    throw new Error("视图更新失败: " + JSON.stringify(result.diagnostics));
  }
}

/** 首次挂载 / 切页：导航 active + 页面子树 + 页面数据，一次提交。 */
export function applyPage(
  runtime: TreeRuntime,
  tree: ViewTree,
  views: readonly ViewInfo[],
  active: string,
  state: UpdateState,
): void {
  const ops: WireOp[] = [...navActiveOps(views, active), ...pageContentOps(runtime, tree, state)];
  applyOpsBatch(runtime, ops, state);
}

function updateOps(
  runtime: TreeRuntime,
  update: UpdateBatch["updates"][number],
  state: UpdateState,
): WireOp[] {
  switch (update.kind) {
    case "tree":
      return pageContentOps(runtime, update, state);
    case "node": {
      if (ENGINE_IDS.has(update.id)) {
        throw new MissingTargetError(update.id);
      }
      const document = runtime.document;
      if (document === null) {
        throw new Error("树还没挂载");
      }
      const found = locate(document.root, update.id);
      if (found === null || found.parent === null) {
        throw new MissingTargetError(update.id);
      }
      validateNode(update.root);
      return [
        {
          op: "replace",
          id: update.id,
          node: rechain(update.root, found.parent.chain, found.node.order),
        },
      ];
    }
    case "data":
      return dataOps(runtime, { [update.source]: update }, state);
    default:
      throw new Error("未知的更新类型");
  }
}

/** 一批更新按声明序逐条提交；每条是一个不可分的快照。 */
export function applyUpdateBatch(
  runtime: TreeRuntime,
  batch: UpdateBatch,
  state: UpdateState,
): void {
  for (const update of batch.updates) {
    applyOpsBatch(runtime, updateOps(runtime, update, state), state);
  }
}
