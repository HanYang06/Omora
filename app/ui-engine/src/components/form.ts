import type { Node } from "../renderer/types";
import { handlerOf } from "../renderer/events";
import type { Kind, KindRegistry, RenderContext } from "../renderer/types";

/** 表单输入类 kind：button / input / textarea / number_input / slider / progress。 */

/** 元素 → 当前节点；handler id 可能随更新变，事件里必须读最新的。 */
const nodeOf = new WeakMap<HTMLElement, Node>();

function propOf(node: Node, name: string): string | undefined {
  const value = node.props[name];
  return typeof value === "string" ? value : undefined;
}

function textOf(node: Node): string {
  const value = node.props.text;
  return typeof value === "string" ? value : "";
}

function flagOf(node: Node, name: string): boolean {
  return node.props[name] === true;
}

/** 监听 + 清理登记：卸载时按账本逆序撤销。 */
function listen(
  target: HTMLElement,
  name: string,
  listener: EventListener,
  ctx: RenderContext,
): void {
  target.addEventListener(name, listener);
  ctx.cleanup(() => {
    target.removeEventListener(name, listener);
  });
}

/** 聚焦中的控件不重写 value / selection。 */
function isFocused(el: HTMLElement): boolean {
  return el.ownerDocument.activeElement === el;
}

function required<T extends Element>(parent: ParentNode, selector: string): T {
  const el = parent.querySelector<T>(selector);
  if (el === null) {
    throw new Error(`表单控件缺少 ${selector}`);
  }
  return el;
}

/** input / textarea 的 value 只用于预填：数据值变了、且用户没在输入时才写。 */
function syncTextValue(
  field: HTMLInputElement | HTMLTextAreaElement,
  node: Node,
  previous: Node | undefined,
): void {
  if (previous !== undefined && previous.props.value === node.props.value) {
    return;
  }
  if (isFocused(field)) {
    return;
  }
  field.value = propOf(node, "value") ?? "";
}

function syncButton(el: HTMLButtonElement, node: Node): void {
  const handler = handlerOf(node, "click");
  const variant = propOf(node, "variant");
  el.className = variant === "ghost" ? "omora-button omora-button--ghost" : "omora-button";
  el.dataset.type = "button";
  if (handler === undefined) {
    el.removeAttribute("data-handler");
  } else {
    el.dataset.handler = handler;
  }
  el.disabled = handler === undefined;
  el.textContent = textOf(node);
}

const button: Kind = {
  create(node, ctx) {
    const el = document.createElement("button");
    el.type = "button";
    nodeOf.set(el, node);
    syncButton(el, node);
    listen(
      el,
      "click",
      () => {
        const current = nodeOf.get(el);
        const handler = current === undefined ? undefined : handlerOf(current, "click");
        if (handler !== undefined) {
          ctx.event(handler, {});
        }
      },
      ctx,
    );
    return el;
  },
  update(el, node) {
    nodeOf.set(el, node);
    syncButton(el as HTMLButtonElement, node);
  },
  childrenHosts: () => null,
};

function syncInput(wrapper: HTMLElement, node: Node, previous: Node | undefined): void {
  const input = required<HTMLInputElement>(wrapper, "input.omora-capture-input");
  input.placeholder = propOf(node, "placeholder") ?? "";
  syncTextValue(input, node, previous);
  if (propOf(node, "value") !== undefined) {
    wrapper.querySelector(".omora-capture-plus")?.remove();
    wrapper.querySelector(".omora-capture-hint")?.remove();
    return;
  }
  if (wrapper.querySelector(".omora-capture-plus") === null) {
    const plus = document.createElement("span");
    plus.className = "omora-capture-plus";
    plus.setAttribute("aria-hidden", "true");
    plus.textContent = "+";
    wrapper.insertBefore(plus, input);
  }
  if (wrapper.querySelector(".omora-capture-hint") === null) {
    const hint = document.createElement("span");
    hint.className = "omora-capture-hint";
    hint.setAttribute("aria-hidden", "true");
    hint.textContent = "回车";
    wrapper.appendChild(hint);
  }
}

const input: Kind = {
  create(node, ctx) {
    const wrapper = document.createElement("div");
    wrapper.className = "omora-capture";
    wrapper.dataset.type = "input";
    const field = document.createElement("input");
    field.className = "omora-capture-input";
    wrapper.appendChild(field);
    nodeOf.set(wrapper, node);
    syncInput(wrapper, node, undefined);
    listen(
      field,
      "keydown",
      (event) => {
        if (!(event instanceof KeyboardEvent) || event.key !== "Enter") {
          return;
        }
        const current = nodeOf.get(wrapper);
        const handler = current === undefined ? undefined : handlerOf(current, "submit");
        if (handler === undefined) {
          return;
        }
        const value = field.value.trim();
        if (value.length === 0) {
          return;
        }
        ctx.event(handler, { value });
        field.value = "";
      },
      ctx,
    );
    return wrapper;
  },
  update(el, node) {
    const previous = nodeOf.get(el);
    nodeOf.set(el, node);
    syncInput(el, node, previous);
  },
  childrenHosts: () => null,
};

export const formKinds: KindRegistry = {
  button,
  input,
};
