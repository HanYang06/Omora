/**
 * V1 树的 kind settings / bind 检查：只出 warning，不挡构建。
 *
 * 契约来自 `contract/kinds_generated.ts`（`scripts/kind_schema.py` 从 Python
 * `omora.sdk.ui` / `omora.sdk.controls` 的 Node 子类生成）。查三件事：
 * - settings 的键必须是这个 kind 声明过的；
 * - settings 的值必须是对应的 JSON 类型；
 * - `bind` 只能出现在 `collection.templates` 里，路径必须是 `item.<字段>`。
 *
 * kind 不在表里（app / page-link / dialog / virtual-list 等引擎内部节点）不查
 * settings，只查 bind 位置。
 */

import type { Node } from "../../contract/tree_generated";
import { treeKindSettings } from "../../contract/kinds_generated";

export type KindCheckCode = "W-TREE-SETTING" | "W-TREE-BIND";

/** 一条非致命诊断；path 是文档内 JSON 指针。 */
export interface KindCheckWarning {
  code: KindCheckCode;
  path: string;
  message: string;
}

function typeOk(expected: string, value: unknown): boolean {
  switch (expected) {
    case "any":
      return true;
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number";
    default:
      return true;
  }
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function checkSettings(
  node: Node,
  path: string,
  kind: string,
  props: Readonly<Record<string, string>>,
): KindCheckWarning[] {
  const found: KindCheckWarning[] = [];
  for (const [name, value] of Object.entries(node.settings)) {
    const expected = props[name];
    if (expected === undefined) {
      found.push({
        code: "W-TREE-SETTING",
        path: `${path}/settings/${name}`,
        message: `kind "${kind}" 不认识 settings.${name}`,
      });
      continue;
    }
    if (!typeOk(expected, value)) {
      found.push({
        code: "W-TREE-SETTING",
        path: `${path}/settings/${name}`,
        message: `kind "${kind}" 的 settings.${name} 要 ${expected}，拿到 ${describe(value)}`,
      });
    }
  }
  for (const name of Object.keys(node.bind)) {
    if (props[name] === undefined) {
      found.push({
        code: "W-TREE-SETTING",
        path: `${path}/bind/${name}`,
        message: `kind "${kind}" 不认识要绑定的 settings.${name}`,
      });
    }
  }
  return found;
}

function checkBind(node: Node, path: string, inTemplate: boolean): KindCheckWarning[] {
  const names = Object.keys(node.bind);
  if (names.length === 0) {
    return [];
  }
  const found: KindCheckWarning[] = [];
  if (!inTemplate) {
    found.push({
      code: "W-TREE-BIND",
      path,
      message: "bind 只在 collection.templates 里解析，这个节点的绑定不会生效",
    });
  }
  for (const name of names) {
    const value = node.bind[name];
    if (typeof value !== "string" || !value.startsWith("item.") || value === "item.") {
      found.push({
        code: "W-TREE-BIND",
        path: `${path}/bind/${name}`,
        message: "bind 路径必须是 item.<字段>",
      });
    }
  }
  return found;
}

function walk(node: Node, path: string, inTemplate: boolean, out: KindCheckWarning[]): void {
  const props = treeKindSettings[node.kind];
  if (props !== undefined) {
    out.push(...checkSettings(node, path, node.kind, props));
  }
  out.push(...checkBind(node, path, inTemplate));
  node.layout.forEach((child, index) => {
    walk(child, `${path}/layout[${String(index)}]`, inTemplate, out);
  });
  for (const [name, template] of Object.entries(node.collection?.templates ?? {})) {
    walk(template, `${path}/collection/templates/${name}`, true, out);
  }
}

/** 检查一份文档；返回按 (path, code, message) 排序的 warning。 */
export function checkTreeSettings(root: Node): KindCheckWarning[] {
  const out: KindCheckWarning[] = [];
  walk(root, "root", false, out);
  return out.sort(
    (left, right) =>
      left.path.localeCompare(right.path) ||
      left.code.localeCompare(right.code) ||
      left.message.localeCompare(right.message),
  );
}
