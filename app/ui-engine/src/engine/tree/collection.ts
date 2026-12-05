/**
 * V1 集合实例化：把 collection 节点按 data[source].items 展开成实例子节点。
 *
 * 只做挂载期展开：实例 id = `<collectionId>#<key>`，子节点 id = `<父实例 id>/<模板节点 id>`；
 * 同 key 跨 replace 稳定，所以 buildNode 的按 id 复用就是 keyed reconcile。
 * bind 用相对路径（item.title / title）解析进 settings；实例不保留 collection。
 * 坏条目只丢自己并记 E-TEMPLATE，其余照常。
 */

import type { Collection, Node as TreeNode } from "../../contract/tree_generated";
import type { TreeRuntimeDiagnostic } from "./types";

export interface CollectionExpansion {
  readonly nodes: TreeNode[];
  readonly diagnostics: TreeRuntimeDiagnostic[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** 相对当前条目解析 bind 路径：`item.a.b` / `a.b` / 裸 `title`。 */
export function resolveItemPath(item: Record<string, unknown>, path: string): unknown {
  const segments = path.split(".");
  if (segments[0] === "item") {
    segments.shift();
  }
  if (segments.length === 0) {
    return undefined;
  }
  let current: unknown = item;
  for (const segment of segments) {
    if (segment === "" || !isRecord(current)) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
}

function instantiate(
  template: TreeNode,
  id: string,
  chain: string,
  item: Record<string, unknown>,
): TreeNode {
  const settings: Record<string, unknown> = { ...template.settings };
  for (const [name, path] of Object.entries(template.bind)) {
    if (typeof path !== "string") {
      continue;
    }
    const value = resolveItemPath(item, path);
    if (value !== undefined) {
      settings[name] = value;
    }
  }
  const node: TreeNode = { ...template, id, chain, settings, bind: {}, layout: [] };
  delete node.collection;
  node.layout = template.layout.map((child) =>
    instantiate(child, id + "/" + child.id, chain + "." + child.id, item),
  );
  return node;
}

/** 按 collection + data 展开实例；没有 data 时返回空列表（数据先到后到都允许）。 */
export function expandCollection(
  slot: TreeNode,
  collection: Collection,
  data: Record<string, unknown>,
): CollectionExpansion {
  const diagnostics: TreeRuntimeDiagnostic[] = [];
  const entry = data[collection.source];
  let items: unknown[] = [];
  if (entry !== undefined) {
    if (isRecord(entry) && Array.isArray(entry.items)) {
      items = entry.items;
    } else {
      diagnostics.push({
        code: "E-TEMPLATE",
        path: "/data/" + collection.source,
        message: "data source 不是 items 形态，collection 没有条目",
      });
    }
  }
  const nodes: TreeNode[] = [];
  const seen = new Set<string>();
  const select = collection.select ?? "template";
  items.forEach((raw, index) => {
    const path = "/data/" + collection.source + "/items/" + String(index);
    if (!isRecord(raw)) {
      diagnostics.push({ code: "E-TEMPLATE", path, message: "条目不是对象，已跳过" });
      return;
    }
    const key = raw[collection.key];
    if (!isText(key)) {
      diagnostics.push({
        code: "E-TEMPLATE",
        path,
        message: "条目缺少 key「" + collection.key + "」，已跳过",
      });
      return;
    }
    const templateName = raw[select];
    if (!isText(templateName)) {
      diagnostics.push({
        code: "E-TEMPLATE",
        path,
        message: "条目「" + key + "」缺少模板字段「" + select + "」，已跳过",
      });
      return;
    }
    const template = collection.templates?.[templateName];
    if (template === undefined) {
      diagnostics.push({
        code: "E-TEMPLATE",
        path,
        message: "条目「" + key + "」选了不存在的模板「" + templateName + "」，已跳过",
      });
      return;
    }
    if (seen.has(key)) {
      diagnostics.push({
        code: "E-ID-DUPLICATE",
        path,
        message: "条目 key「" + key + "」重复，只保留第一条",
      });
      return;
    }
    seen.add(key);
    const id = slot.id + "#" + key;
    const instance = instantiate(template, id, slot.chain + "." + id, raw);
    instance.order = index;
    nodes.push(instance);
  });
  return { nodes, diagnostics };
}
/** 增量里的坏 change 只报这一种码；整批仍可继续。 */
export interface ItemChangeDiagnostic {
  readonly code: "E-PAYLOAD";
  readonly path: string;
  readonly message: string;
}

/** 增量应用结果：条目列表已更新；坏 change 只记诊断、跳过自己，其余照常。 */
export interface ItemChangeResult {
  readonly items: Record<string, unknown>[];
  readonly diagnostics: ItemChangeDiagnostic[];
}

function itemKeyOf(item: unknown, field: string): string | undefined {
  if (!isRecord(item)) {
    return undefined;
  }
  const value = item[field];
  return isText(value) ? value : undefined;
}

/** 身份字段始终以 change.key 为准：条目自带的同名键只用于报告不一致。 */
function findItem(items: readonly unknown[], field: string, key: string): number {
  return items.findIndex((item) => itemKeyOf(item, field) === key);
}

function displayValue(value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value) ?? "（无法序列化的值）";
}

function applyChange(
  items: Record<string, unknown>[],
  raw: unknown,
  position: number,
  field: string,
  path: string,
  diagnostics: ItemChangeDiagnostic[],
): void {
  const fail = (message: string): void => {
    diagnostics.push({ code: "E-PAYLOAD", path: path + "/" + String(position), message });
  };
  if (!isRecord(raw)) {
    fail("第 " + String(position) + " 条 change 不是对象，已跳过");
    return;
  }
  const key = isText(raw.key) ? raw.key : undefined;
  if (key === undefined) {
    fail("第 " + String(position) + " 条 change 缺少非空字符串 key，已跳过");
    return;
  }
  switch (raw.kind) {
    case "insert": {
      if (findItem(items, field, key) !== -1) {
        fail("insert 的 key「" + key + "」已存在，已跳过");
        return;
      }
      const item = raw.item;
      if (!isRecord(item)) {
        fail("insert「" + key + "」的 item 必须是对象，已跳过");
        return;
      }
      const carried = item[field];
      if (carried !== undefined && carried !== key) {
        fail(
          "insert 条目自带 key「" +
            displayValue(carried) +
            "」与 change.key 不一致，以 change.key 为准",
        );
      }
      let at = items.length;
      if (raw.at !== undefined) {
        if (isNonNegativeInt(raw.at)) {
          at = Math.min(raw.at, items.length);
        } else {
          fail("insert「" + key + "」的 at 必须是非负整数，已追加到末尾");
        }
      }
      items.splice(at, 0, { ...item, [field]: key });
      return;
    }
    case "update": {
      const at = findItem(items, field, key);
      if (at === -1) {
        fail("update 的 key「" + key + "」不存在，已跳过");
        return;
      }
      const patch = raw.item;
      if (!isRecord(patch)) {
        fail("update「" + key + "」的 item 必须是对象，已跳过");
        return;
      }
      const carried = patch[field];
      if (carried !== undefined && carried !== key) {
        fail("update「" + key + "」的 item 自带 key 与 change.key 不一致，以 change.key 为准");
      }
      const current = items[at];
      const merged: Record<string, unknown> = isRecord(current)
        ? { ...current, ...patch }
        : { ...patch };
      merged[field] = key;
      items[at] = merged;
      return;
    }
    case "remove": {
      const at = findItem(items, field, key);
      if (at === -1) {
        fail("remove 的 key「" + key + "」不存在，已跳过");
        return;
      }
      items.splice(at, 1);
      return;
    }
    case "move": {
      const from = findItem(items, field, key);
      if (from === -1) {
        fail("move 的 key「" + key + "」不存在，已跳过");
        return;
      }
      if (!isNonNegativeInt(raw.at)) {
        fail("move「" + key + "」的 at 必须是非负整数，已保持原位");
        return;
      }
      const [moved] = items.splice(from, 1);
      if (moved === undefined) {
        fail("move「" + key + "」定位失败，已保持原位");
        return;
      }
      items.splice(Math.min(raw.at, items.length), 0, moved);
      return;
    }
    default:
      fail("第 " + String(position) + " 条 change 的 kind 未知，已跳过");
  }
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * 在已有条目上应用一批增量，返回新的条目列表。
 *
 * 坏 change 只记诊断并跳过（不丢条目、不动无关条目）；应用后的终态必须等于
 * 「用最终条目全量重新实例化」。身份字段由集合声明的 `key` 决定，条目自带的身份
 * 字段与 `change.key` 不一致时以 `change.key` 为准并记诊断。
 */
export function applyItemChanges(
  items: readonly unknown[],
  changes: readonly unknown[],
  field: string,
  path: string,
): ItemChangeResult {
  const diagnostics: ItemChangeDiagnostic[] = [];
  const working: Record<string, unknown>[] = [];
  for (const item of items) {
    working.push(isRecord(item) ? { ...item } : {});
  }
  changes.forEach((change, position) => {
    applyChange(working, change, position, field, path, diagnostics);
  });
  return { items: working, diagnostics };
}
