/**
 * V1 渲染适配器：`dendro.tree/1` 节点 → 现有组件（`Kind`）→ DOM。
 *
 * 只替换「协调层」：DOM 组件本身一行不改，Slot 那套 `DomRenderer` 也不参与。
 * V1 的运行时（TreeRuntime）负责按 id 建 / 更新 / 卸节点，这里负责每个节点的
 * 一次挂载：形状搬运 + placement + 子挂载点。
 *
 * 形状搬运：
 * - `kind` → `type`，`settings` → `props`，`on` → `events`（只收字符串 handler id）；
 * - `layout` 由运行时挂，不塞进 `children`；但部分 kind 读子节点数据（tabs / search），
 *   所以直接子节点按同规则浅搬（不递归），够读 props 就够了。
 *
 * placement：`slot.size` → 内联 width / height（数字按 px，"fill" → 100%），
 * `slot.align` → align-self。V1 没有 Slot 的 flow / gap / scroll 描述符，
 * 这些由 kind 自己（column / row / list…）表达。
 */

import type { A11y, Node as TreeNode, Placement } from "../../contract/tree_generated";
import { NodeRendererRegistry } from "../../engine/tree/registry";
import { TreeRuntime } from "../../engine/tree/runtime";
import type {
  NodeRenderer,
  NodeRendererMount,
  RendererRegistry,
  TreeHost,
  TreeOutput,
} from "../../engine/tree/types";
import { treeKinds } from "../../components/tree_kinds";
import type { Kind, KindRegistry, Node as LegacyNode, RenderContext } from "../../renderer/types";
import IntlMessageFormat from "intl-messageformat";
import { DomTreeHost } from "./tree_host";
import { attachNodeCss, detachNodeCss } from "./node_css";

const DEFAULT_LOCALE = "zh-CN";

interface DocumentSnapshot {
  readonly data: Record<string, unknown>;
  readonly messages: Record<string, string>;
  readonly locale: string;
}

function asElement(output: TreeOutput): HTMLElement {
  if (!(output instanceof HTMLElement)) {
    throw new Error("V1 渲染输出不是 HTMLElement");
  }
  return output;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatMessage(template: string, locale: string): string {
  try {
    const formatted = new IntlMessageFormat(template, locale).format();
    return Array.isArray(formatted) ? formatted.join("") : String(formatted);
  } catch {
    return template;
  }
}

function propsOf(node: TreeNode, snapshot: DocumentSnapshot): Record<string, unknown> {
  const props: Record<string, unknown> = { ...node.settings };
  if (node.collection?.virtual === true) {
    const entry = snapshot.data[node.collection.source];
    props.items = isRecord(entry) && Array.isArray(entry.items) ? entry.items : [];
  }
  if (node.i18n !== undefined) {
    for (const [prop, key] of Object.entries(node.i18n)) {
      const template = snapshot.messages[key];
      if (template !== undefined) {
        props[prop] = formatMessage(template, snapshot.locale);
      }
    }
  }
  return props;
}

function handlersOf(on: Record<string, unknown>): Record<string, string> {
  const events: Record<string, string> = {};
  for (const [name, value] of Object.entries(on)) {
    if (typeof value === "string" && value.length > 0) {
      events[name] = value;
    }
  }
  return events;
}

/** 直接子节点浅搬：kind 读子节点数据时（tabs / search）能拿到 props / events。 */
function shallowChild(node: TreeNode, snapshot: DocumentSnapshot): LegacyNode {
  return {
    type: node.kind,
    props: propsOf(node, snapshot),
    children: [],
    id: node.id,
    events: handlersOf(node.on),
  };
}

function toLegacyNode(node: TreeNode, snapshot: DocumentSnapshot): LegacyNode {
  return {
    type: node.kind,
    props: propsOf(node, snapshot),
    children: node.layout.map((child) => shallowChild(child, snapshot)),
    id: node.id,
    events: handlersOf(node.on),
  };
}

function cssSize(value: string | number): string {
  if (typeof value === "number") {
    return String(value) + "px";
  }
  return value === "fill" ? "100%" : value;
}

function alignValue(align: NonNullable<Placement["align"]>): string {
  if (align === "start") {
    return "flex-start";
  }
  if (align === "center") {
    return "center";
  }
  return "stretch";
}

/**
 * 作者声明的无障碍语义：渲染器统一落到元素上，覆盖组件默认值。
 * 只清自己写过的属性，组件自己设的 aria 不动。
 */
const appliedA11y = new WeakMap<HTMLElement, A11y>();

function applyA11y(el: HTMLElement, a11y: A11y | undefined): void {
  const previous = appliedA11y.get(el) ?? {};
  const next = a11y ?? {};
  const attrs: readonly [keyof A11y, string][] = [
    ["role", "role"],
    ["label", "aria-label"],
    ["description", "aria-description"],
  ];
  for (const [key, attr] of attrs) {
    if (next[key] === previous[key]) {
      continue;
    }
    const value = next[key];
    if (value === undefined) {
      el.removeAttribute(attr);
    } else {
      el.setAttribute(attr, value);
    }
  }
  appliedA11y.set(el, next);
}

/** 把 V1 placement 落到元素上；字段消失时清掉，避免 update 后残留。 */
function applyPlacement(el: HTMLElement, slot: Placement | undefined): void {
  const width = slot?.size?.width;
  const height = slot?.size?.height;
  setStyle(el, "width", width === undefined ? undefined : cssSize(width));
  setStyle(el, "height", height === undefined ? undefined : cssSize(height));
  setStyle(el, "alignSelf", slot?.align === undefined ? undefined : alignValue(slot.align));
}

function setStyle(
  el: HTMLElement,
  name: "width" | "height" | "alignSelf",
  value: string | undefined,
): void {
  if (value === undefined) {
    el.style.removeProperty(name === "alignSelf" ? "align-self" : name);
    return;
  }
  el.style[name] = value;
}

/** kind 的子挂载点；null / 空数组 = 这个 kind 不接受子节点。 */
function childHostsOf(kind: Kind, el: HTMLElement, node: LegacyNode): HTMLElement[] {
  if (kind.childrenHosts === undefined) {
    return [el];
  }
  const hosts = kind.childrenHosts(el, node);
  if (hosts === null) {
    return [];
  }
  return hosts.filter((host): host is HTMLElement => host !== null);
}

/**
 * 集合实例 id = `<slotId>#<key>`，模板子节点 id = `<实例 id>/<模板节点 id>`。
 * 事件回传的 `item` 就是实例 key：模板 handler id 由所有实例共享，插件靠它分辨点的是哪条。
 */
function instanceItemKey(id: string): string | undefined {
  const hash = id.indexOf("#");
  if (hash < 0) {
    return undefined;
  }
  const rest = id.slice(hash + 1);
  const slash = rest.indexOf("/");
  return slash < 0 ? rest : rest.slice(0, slash);
}

/** 一个节点一个 ctx：实例节点的事件补上 item=key；调用方自己传了 item 就保留。 */
function nodeContext(base: RenderContext, itemKey: () => string | undefined): RenderContext {
  return {
    event(handler, payload) {
      const item = itemKey();
      if (item === undefined || (payload !== undefined && Object.hasOwn(payload, "item"))) {
        base.event(handler, payload);
        return;
      }
      base.event(handler, payload === undefined ? { item } : { ...payload, item });
    },
    loadMedia(media) {
      return base.loadMedia(media);
    },
    cleanup(dispose) {
      base.cleanup(dispose);
    },
  };
}

/** 一个 V1 节点的渲染器：mount / update / unmount 都用同一个 Kind 实例。 */
export function createTreeKindRenderer(kind: Kind, context: RenderContext): NodeRenderer {
  let childHost: DomTreeHost | null = null;
  let snapshot: DocumentSnapshot = { data: {}, messages: {}, locale: DEFAULT_LOCALE };
  let itemKey: string | undefined;
  let cssClass: string | undefined;
  let cssText: string | undefined;
  const nodeScope = nodeContext(context, () => itemKey);
  return {
    setData(
      data: Record<string, unknown>,
      messages: Record<string, string> = {},
      locale: string = DEFAULT_LOCALE,
    ): void {
      snapshot = { data, messages, locale };
    },
    mount(node: TreeNode): NodeRendererMount {
      itemKey = instanceItemKey(node.id);
      const legacy = toLegacyNode(node, snapshot);
      const el = kind.create(legacy, nodeScope);
      el.dataset.nodeId = node.id;
      cssText = node.css;
      cssClass = attachNodeCss(el, node.css);
      applyA11y(el, node.a11y);
      applyPlacement(el, node.slot);
      const hosts = childHostsOf(kind, el, legacy);
      childHost = hosts.length === 0 ? null : new DomTreeHost(hosts);
      return { output: el, host: childHost };
    },
    update(node: TreeNode, output: TreeOutput): void {
      itemKey = instanceItemKey(node.id);
      const el = asElement(output);
      const legacy = toLegacyNode(node, snapshot);
      kind.update?.(el, legacy, nodeScope);
      el.dataset.nodeId = node.id;
      if (node.css !== cssText) {
        detachNodeCss(el, cssClass);
        cssText = node.css;
        cssClass = attachNodeCss(el, node.css);
      }
      applyA11y(el, node.a11y);
      applyPlacement(el, node.slot);
      if (childHost !== null) {
        childHost.replaceHosts(childHostsOf(kind, el, legacy));
      }
    },
    unmount(_node: TreeNode, output: TreeOutput): void {
      detachNodeCss(asElement(output), cssClass);
      cssClass = undefined;
      cssText = undefined;
      kind.destroy?.(asElement(output));
    },
  };
}

/** V1 kind 词表 → 运行时注册表；每个节点一个渲染器实例。 */
export function createTreeRegistry(
  context: RenderContext,
  kinds: KindRegistry = treeKinds,
): RendererRegistry {
  const registry = new NodeRendererRegistry();
  for (const [name, kind] of Object.entries(kinds)) {
    registry.register(name, () => createTreeKindRenderer(kind, context));
  }
  return registry;
}

/**
 * 把一份 `dendro.tree/1` 文档挂到容器上；失败直接抛（带诊断），不留半棵树。
 * 返回 runtime，调用方负责 replace / unmount / dispose。
 */
export function mountTreeDocument(
  container: HTMLElement,
  document: unknown,
  context: RenderContext,
  kinds: KindRegistry = treeKinds,
): TreeRuntime {
  const host: TreeHost = new DomTreeHost([container]);
  const runtime = new TreeRuntime({ host, renderers: createTreeRegistry(context, kinds) });
  const mounted = runtime.mount(document);
  if (!mounted.ok) {
    runtime.dispose();
    throw new Error("V1 文档挂载失败：" + JSON.stringify(mounted.diagnostics));
  }
  return runtime;
}
