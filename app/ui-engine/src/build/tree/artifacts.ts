/**
 * 构建期产物：把 `scripts/static_tree.py` 产的「视图页树」拼成每页一份
 * `dendro.tree/1` 文档，外加 manifest。纯函数，不做 IO；Vite 插件只负责读输入、写产物。
 *
 * 输入（`omora.view.build/1`）是 `ui.views / ui.view` 的结果：
 * `{ name, title, icon?, route, root, data? }`。这里用引擎的 root 生成器把页树挂进
 * 页面容器，补 chain / order / pages / active——和运行时的挂载语义一致，不再走
 * base + partials 的链接期组合。
 *
 * 产物形状（`dist/tree/`）：
 * - `manifest.json`：default + 每页的 name / title / route / file / hash / nodes；
 * - `pages/<name>.json`：自包含的 `dendro.tree/1` 文档。
 */

import { createHash } from "node:crypto";
import { rechainPageTree } from "../../contract/rechain";
import { buildRootDocument, PAGE_ID } from "../../contract/shell";
import type { Document, Node } from "../../contract/tree_generated";
import { validateTree } from "../../contract/tree";
import { checkTreeSettings } from "./kind_check";

/** 输入格式；和 Python `scripts/static_tree.py` 同值。 */
export const TREE_BUILD_FORMAT = "omora.view.build/1";
/** 产物 manifest 的格式；`scripts/tree_artifacts.py` 按这个值验。 */
export const TREE_ARTIFACT_FORMAT = "omora.tree.build/1";

/** 一条构建诊断；path 是「输入定位 + 节点路径」。 */
export interface TreeBuildDiagnostic {
  code: string;
  path: string;
  message: string;
}

/** 一页的数据快照；items 与 value 二选一。 */
export interface TreeViewData {
  items?: Record<string, unknown>[];
  value?: unknown;
}

/** 一个视图的构建输入：名字 / 标题 / 路由 / 页树 / 数据快照。 */
export interface TreeViewInput {
  name: string;
  title: string;
  icon?: string;
  route: string;
  root: Node;
  data?: Record<string, TreeViewData>;
}

/** 整份构建输入。 */
export interface TreeBuildInput {
  format: string;
  default: string;
  views: readonly TreeViewInput[];
}

/** 一页的产物：文件名 + 内容 + 内容哈希 + 节点数。 */
export interface TreeArtifact {
  name: string;
  title: string;
  route: string;
  file: string;
  hash: string;
  nodes: number;
  json: string;
}

/** manifest 里的一页（产物去掉正文）。 */
export interface TreeManifestPage {
  name: string;
  title: string;
  route: string;
  file: string;
  hash: string;
  nodes: number;
}

/** 产物清单：运行时按 default / route 找文件。 */
export interface TreeManifest {
  format: string;
  default: string;
  pages: TreeManifestPage[];
}

export type TreeArtifactsResult =
  | {
      ok: true;
      documents: TreeArtifact[];
      manifest: TreeManifest;
      manifestJson: string;
      /** 非致命诊断（settings / bind）；构建不因它们失败。 */
      warnings: TreeBuildDiagnostic[];
    }
  | { ok: false; diagnostics: TreeBuildDiagnostic[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function fail(
  code: string,
  path: string,
  message: string,
): {
  ok: false;
  diagnostics: TreeBuildDiagnostic[];
} {
  return { ok: false, diagnostics: [{ code, path, message }] };
}

/** 把文档 / 节点路径挂到视图下标下，统一成 `views[i].root/...`。 */
function at(where: string, path: string): string {
  if (path.startsWith("/root")) {
    return where + ".root" + path.slice("/root".length);
  }
  return path.startsWith("/") ? where + path : where + "." + path;
}

function isViewData(value: unknown): value is TreeViewData {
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

function isDataMap(value: unknown): value is Record<string, TreeViewData> {
  return isRecord(value) && Object.values(value).every(isViewData);
}

/** 输入信封校验；错误全部收集，一次给出。 */
function parseInput(
  value: unknown,
): { ok: true; input: TreeBuildInput } | { ok: false; diagnostics: TreeBuildDiagnostic[] } {
  if (!isRecord(value)) {
    return fail("E-BUILD-INPUT", "", "构建输入必须是对象");
  }
  const diagnostics: TreeBuildDiagnostic[] = [];
  if (value.format !== TREE_BUILD_FORMAT) {
    diagnostics.push({
      code: "E-BUILD-INPUT",
      path: "format",
      message: `format 必须是 "${TREE_BUILD_FORMAT}"`,
    });
  }
  const rawViews = value.views;
  if (!Array.isArray(rawViews) || rawViews.length === 0) {
    diagnostics.push({ code: "E-BUILD-INPUT", path: "views", message: "views 必须是非空数组" });
  }
  const views: TreeViewInput[] = [];
  const seen = new Set<string>();
  if (Array.isArray(rawViews)) {
    rawViews.forEach((entry: unknown, index) => {
      const where = `views[${String(index)}]`;
      if (!isRecord(entry)) {
        diagnostics.push({ code: "E-BUILD-INPUT", path: where, message: "视图必须是对象" });
        return;
      }
      const name = nonEmptyString(entry.name);
      const title = nonEmptyString(entry.title);
      const route = nonEmptyString(entry.route) ?? (name === null ? null : "/" + name);
      if (name === null) {
        diagnostics.push({
          code: "E-BUILD-INPUT",
          path: `${where}.name`,
          message: "name 必须是非空字符串",
        });
        return;
      }
      if (seen.has(name)) {
        diagnostics.push({
          code: "E-BUILD-INPUT",
          path: `${where}.name`,
          message: `重复视图名: ${name}`,
        });
        return;
      }
      seen.add(name);
      if (title === null) {
        diagnostics.push({
          code: "E-BUILD-INPUT",
          path: `${where}.title`,
          message: "title 必须是非空字符串",
        });
      }
      if (route === null) {
        diagnostics.push({
          code: "E-BUILD-INPUT",
          path: `${where}.route`,
          message: "route 必须是非空字符串",
        });
      }
      if (!isRecord(entry.root)) {
        diagnostics.push({
          code: "E-BUILD-INPUT",
          path: `${where}.root`,
          message: "root 必须是节点对象",
        });
      } else if (entry.data !== undefined && !isDataMap(entry.data)) {
        diagnostics.push({
          code: "E-BUILD-INPUT",
          path: `${where}.data`,
          message: "data 必须是 {items | value} 的快照表",
        });
      } else {
        views.push({
          name,
          title: title ?? name,
          ...(typeof entry.icon === "string" && entry.icon.length > 0 ? { icon: entry.icon } : {}),
          route: route ?? "/" + name,
          root: entry.root as unknown as Node,
          ...(entry.data === undefined ? {} : { data: entry.data }),
        });
      }
    });
  }
  const fallback = views[0]?.name ?? "";
  const defaultValue = nonEmptyString(value.default) ?? fallback;
  if (defaultValue === "" || !seen.has(defaultValue)) {
    diagnostics.push({
      code: "E-BUILD-INPUT",
      path: "default",
      message: "default 必须是 views 里的一个 name",
    });
  }
  if (diagnostics.length > 0) {
    return { ok: false, diagnostics };
  }
  return { ok: true, input: { format: TREE_BUILD_FORMAT, default: defaultValue, views } };
}

/** 产物文件名：`tree/pages/<name>.json`。 */
export function artifactFile(name: string): string {
  return `tree/pages/${name}.json`;
}

function hashOf(json: string): string {
  return createHash("sha256").update(json).digest("hex").slice(0, 16);
}

/** 构建期可注入的已知 kind 集合；不传 = 不查 kind 存在性（纯组合测试用）。 */
export interface TreeArtifactsOptions {
  kinds?: ReadonlySet<string>;
}

/** 遍历整棵树（含 collection.templates），收集未知 kind；path 是文档内指针。 */
function unknownKinds(node: Node, known: ReadonlySet<string>, path: string): TreeBuildDiagnostic[] {
  const found: TreeBuildDiagnostic[] = [];
  if (!known.has(node.kind)) {
    found.push({
      code: "E-TREE-KIND",
      path: path + "/kind",
      message: "没有注册的 kind: " + node.kind,
    });
  }
  node.layout.forEach((child, index) => {
    found.push(...unknownKinds(child, known, `${path}/layout[${String(index)}]`));
  });
  for (const [name, template] of Object.entries(node.collection?.templates ?? {})) {
    found.push(...unknownKinds(template, known, `${path}/collection/templates/${name}`));
  }
  return found;
}

function findNode(node: Node, id: string): Node | null {
  if (node.id === id) {
    return node;
  }
  for (const child of node.layout) {
    const found = findNode(child, id);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

/** 视图 → 一份自包含文档：引擎 root + 页面容器里的页树 + 数据快照。 */
export function buildViewDocument(views: readonly TreeViewInput[], view: TreeViewInput): Document {
  const document = buildRootDocument(
    views.map((entry) => ({
      name: entry.name,
      title: entry.title,
      ...(entry.icon === undefined ? {} : { icon: entry.icon }),
    })),
    view.name,
  );
  const container = findNode(document.root, PAGE_ID);
  if (container === null) {
    throw new Error("引擎 root 里没有页面容器");
  }
  container.layout = [rechainPageTree(view.root, container.chain, 10)];
  document.pages = [{ id: PAGE_ID, title: view.title, route: view.route }];
  document.active = PAGE_ID;
  document.data = view.data ?? {};
  return document;
}

/** 文档的节点数：layout 递归，collection.templates 里的模板子树也算。 */
export function countNodes(node: Node): number {
  let total = 1;
  for (const child of node.layout) {
    total += countNodes(child);
  }
  for (const template of Object.values(node.collection?.templates ?? {})) {
    total += countNodes(template);
  }
  return total;
}

/**
 * 输入 → 每页文档 + manifest；任何一页失败就整次失败（不产出半套产物）。
 * 同一份输入永远得到同一批文件名、同一批 hash。
 */
export function buildTreeArtifacts(
  value: unknown,
  options: TreeArtifactsOptions = {},
): TreeArtifactsResult {
  const parsed = parseInput(value);
  if (!parsed.ok) {
    return parsed;
  }
  const documents: TreeArtifact[] = [];
  const diagnostics: TreeBuildDiagnostic[] = [];
  const warnings: TreeBuildDiagnostic[] = [];
  parsed.input.views.forEach((view, index) => {
    const where = `views[${String(index)}]`;
    const shape = validateTree(view.root, "node");
    if (shape.length > 0) {
      for (const diagnostic of shape) {
        diagnostics.push({
          code: diagnostic.code,
          path: at(where + ".root", diagnostic.path),
          message: diagnostic.message,
        });
      }
      return;
    }
    const document = buildViewDocument(parsed.input.views, view);
    const documentShape = validateTree(document, "document");
    if (documentShape.length > 0) {
      for (const diagnostic of documentShape) {
        diagnostics.push({
          code: diagnostic.code,
          path: at(where, diagnostic.path),
          message: diagnostic.message,
        });
      }
      return;
    }
    if (options.kinds !== undefined) {
      const unknown = unknownKinds(document.root, options.kinds, "root");
      if (unknown.length > 0) {
        for (const diagnostic of unknown) {
          diagnostics.push({
            ...diagnostic,
            path: at(where, diagnostic.path),
          });
        }
        return;
      }
    }
    for (const warning of checkTreeSettings(document.root)) {
      warnings.push({
        code: warning.code,
        path: at(where, warning.path),
        message: warning.message,
      });
    }
    const json = JSON.stringify(document);
    documents.push({
      name: view.name,
      title: view.title,
      route: view.route,
      file: artifactFile(view.name),
      hash: hashOf(json),
      nodes: countNodes(document.root),
      json,
    });
  });
  if (diagnostics.length > 0 || documents.length !== parsed.input.views.length) {
    return { ok: false, diagnostics };
  }
  const manifest: TreeManifest = {
    format: TREE_ARTIFACT_FORMAT,
    default: parsed.input.default,
    pages: documents.map((document) => ({
      name: document.name,
      title: document.title,
      route: document.route,
      file: document.file,
      hash: document.hash,
      nodes: document.nodes,
    })),
  };
  return { ok: true, documents, manifest, manifestJson: JSON.stringify(manifest), warnings };
}
