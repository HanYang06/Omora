/**
 * 引擎持有的视图协议：插件交一棵页树，更新只有三种——整页、节点、数据。
 *
 * 三条消息都不带版本号、base、seq：页树 / 节点 / 数据都是快照，重复到达无害，
 * 丢了重发即可。全局位置（chain / order / 全局 id）由引擎在挂载时补，插件不需要
 * 知道 root 长什么样。
 *
 * 这里只做线上形状的窄校验；节点语义仍由 `contract/tree.ts` 与运行时校验。
 */

import type { Node } from "./tree_generated";

/** 一个视图：导航上的一条，也是 `ui.view(name)` 的名字。 */
export interface ViewInfo {
  name: string;
  title: string;
  icon?: string;
}

/** `ui.views` 的回包。 */
export interface ViewList {
  kind: "views";
  views: ViewInfo[];
}

/** 一个数据源的快照；items 与 value 二选一。 */
export interface ViewData {
  items?: Record<string, unknown>[];
  value?: unknown;
}

/** 一页的树；data 是这一页挂载时要带上的数据快照。 */
export interface ViewTree {
  kind: "tree";
  root: Node;
  data?: Record<string, ViewData>;
}

/** 整页替换。 */
export interface TreeUpdate {
  kind: "tree";
  root: Node;
  data?: Record<string, ViewData>;
}

/** 从某个本地节点往下换一棵子树。 */
export interface NodeUpdate {
  kind: "node";
  id: string;
  root: Node;
}

/** 某个数据源的新快照。 */
export interface DataUpdate {
  kind: "data";
  source: string;
  items?: Record<string, unknown>[];
  value?: unknown;
}

export type ViewUpdate = TreeUpdate | NodeUpdate | DataUpdate;

/** 一批更新；view 是这一页的名字，引擎只处理当前页。 */
export interface UpdateBatch {
  kind: "updates";
  view: string;
  updates: ViewUpdate[];
}

const ID = /^[0-9a-f]{16}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isViewInfo(value: unknown): value is ViewInfo {
  if (!isRecord(value) || !nonEmptyString(value.name) || !nonEmptyString(value.title)) {
    return false;
  }
  return value.icon === undefined || nonEmptyString(value.icon);
}

function isData(value: unknown): value is ViewData {
  if (!isRecord(value)) {
    return false;
  }
  const items = value.items;
  const hasItems = items !== undefined;
  const hasValue = value.value !== undefined;
  if (hasItems === hasValue) {
    return false;
  }
  return !hasItems || (Array.isArray(items) && items.every(isRecord));
}

function isDataMap(value: unknown): value is Record<string, ViewData> {
  return isRecord(value) && Object.values(value).every(isData);
}

/** `ui.views` 回包；不合法返回 null。 */
export function parseViewList(value: unknown): ViewList | null {
  if (!isRecord(value) || value.kind !== "views" || !Array.isArray(value.views)) {
    return null;
  }
  if (!value.views.every(isViewInfo)) {
    return null;
  }
  return { kind: "views", views: value.views };
}

/** `ui.view(name)` 回包；不合法返回 null。 */
export function parseViewTree(value: unknown): ViewTree | null {
  if (!isRecord(value) || value.kind !== "tree" || !isRecord(value.root)) {
    return null;
  }
  if (value.data !== undefined && !isDataMap(value.data)) {
    return null;
  }
  return value as unknown as ViewTree;
}

function isUpdate(value: unknown): value is ViewUpdate {
  if (!isRecord(value)) {
    return false;
  }
  switch (value.kind) {
    case "tree":
      return isRecord(value.root) && (value.data === undefined || isDataMap(value.data));
    case "node":
      return typeof value.id === "string" && ID.test(value.id) && isRecord(value.root);
    case "data":
      return (
        nonEmptyString(value.source) &&
        (value.items === undefined) !== (value.value === undefined) &&
        (value.items === undefined || (Array.isArray(value.items) && value.items.every(isRecord)))
      );
    default:
      return false;
  }
}

/** 一批更新；不合法返回 null。 */
export function parseUpdateBatch(value: unknown): UpdateBatch | null {
  if (
    !isRecord(value) ||
    value.kind !== "updates" ||
    !nonEmptyString(value.view) ||
    !Array.isArray(value.updates) ||
    !value.updates.every(isUpdate)
  ) {
    return null;
  }
  return value as unknown as UpdateBatch;
}

/**
 * 数据快照 → 一条 data op 的负载；items 与 value 二选一。
 * 调用方负责补 revision：revision 由引擎自己涨，线上不传。
 */
export function dataPayload(
  data: ViewData,
): { items: Record<string, unknown>[] } | { value: unknown } {
  if (data.items !== undefined) {
    return { items: data.items };
  }
  return { value: data.value };
}
