/**
 * 引擎持有的 root：app + 导航 + 主区 + 页面容器。
 *
 * root 的 id / chain / order 全在这里生成，插件不需要知道。导航来自 `ui.views`
 * 的页列表；点击导航走本地 handler（`engine:nav:<name>`），由会话截住，不回 Python。
 *
 * 页面容器是唯一挂载点：一页内容整棵挂进去，切页就是换这一棵子树。
 */

import type { Document, Node } from "./tree_generated";
import type { ViewInfo } from "./view";

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;

/** 稳定 key → 16 位小写十六进制；同一 key 永远同一个 id。 */
export function stableId(key: string): string {
  let hash = FNV_OFFSET;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= BigInt(key.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * FNV_PRIME);
  }
  return hash.toString(16).padStart(16, "0");
}

export const ROOT_ID = stableId("omora.engine/root");
export const NAV_ID = stableId("omora.engine/nav");
export const MAIN_ID = stableId("omora.engine/main");
export const PAGE_ID = stableId("omora.engine/page");

export const ROOT_CHAIN = ROOT_ID;
export const NAV_CHAIN = ROOT_CHAIN + "." + NAV_ID;
export const MAIN_CHAIN = ROOT_CHAIN + "." + MAIN_ID;
export const PAGE_CHAIN = MAIN_CHAIN + "." + PAGE_ID;

export const NAV_HANDLER_PREFIX = "engine:nav:";

/** 一个视图在导航里的节点 id。 */
export function navNodeId(name: string): string {
  return stableId("omora.engine/nav/" + name);
}

/** 导航点击的本地 handler id。 */
export function navHandler(name: string): string {
  return NAV_HANDLER_PREFIX + name;
}

export function isNavHandler(handler: string): boolean {
  return handler.startsWith(NAV_HANDLER_PREFIX);
}

export function navNameOf(handler: string): string {
  return handler.slice(NAV_HANDLER_PREFIX.length);
}

function baseNode(
  id: string,
  chain: string,
  kind: string,
  order: number,
  over: Partial<Node> = {},
): Node {
  return {
    id,
    chain,
    kind,
    order,
    layout: [],
    settings: {},
    bind: {},
    on: {},
    emit: {},
    ...over,
  };
}

function navNode(view: ViewInfo, index: number, active: string): Node {
  const id = navNodeId(view.name);
  const settings: Record<string, unknown> = {
    label: view.title,
    route: "/" + view.name,
    active: view.name === active,
  };
  if (view.icon !== undefined) {
    settings.icon = view.icon;
  }
  return baseNode(id, NAV_CHAIN + "." + id, "page-link", (index + 1) * 10, {
    title: view.title,
    settings,
    on: { click: navHandler(view.name) },
  });
}

/** 引擎的整棵 root 文档；页面容器还空着，等 `ui.view` 的第一棵页树。 */
export function buildRootDocument(views: readonly ViewInfo[], active: string): Document {
  const nav = baseNode(NAV_ID, NAV_CHAIN, "column", 10, {
    title: "nav",
    layout: views.map((view, index) => navNode(view, index, active)),
  });
  const page = baseNode(PAGE_ID, PAGE_CHAIN, "column", 10, {
    title: "page",
    slot: { size: { width: "fill" } },
  });
  const main = baseNode(MAIN_ID, MAIN_CHAIN, "column", 20, {
    title: "main",
    layout: [page],
    slot: { size: { width: "fill" } },
  });
  const root = baseNode(ROOT_ID, ROOT_CHAIN, "app", 0, {
    title: "root",
    layout: [nav, main],
  });
  return {
    schema: "dendro.tree/1",
    version: 1,
    root,
    pages: [],
    active: "",
    data: {},
  };
}

/** 切页时只改导航的 active；每个导航项一条 setProps。 */
export interface NavActiveOp {
  op: "setProps";
  id: string;
  props: { active: boolean };
}

export function navActiveOps(views: readonly ViewInfo[], active: string): NavActiveOp[] {
  return views.map((view) => ({
    op: "setProps",
    id: navNodeId(view.name),
    props: { active: view.name === active },
  }));
}
