// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { Node } from "../../src/renderer/types";
import { handlerOf } from "../../src/renderer/events";
import { mount, type Mounted } from "./testing";

/** 表单输入类 kind：渲染标签/class、事件 id、更新与清理都在真实 DOM 上验。 */

function node(
  type: string,
  props: Record<string, unknown> = {},
  children: Node[] = [],
  id?: string,
): Node {
  const result: Node = { type, props, children };
  if (id !== undefined) {
    result.id = id;
  }
  return result;
}

/** 每个测试挂出去的树统一收尾，避免 DOM 泄漏。 */
const open: Mounted[] = [];

function render(root: Node): Mounted {
  const mounted = mount(root);
  open.push(mounted);
  return mounted;
}

afterEach(() => {
  for (const mounted of open.splice(0)) {
    mounted.destroy();
  }
});

function query<T extends Element = HTMLElement>(mounted: Mounted, selector: string): T {
  const el = mounted.root.querySelector<T>(selector);
  if (el === null) {
    throw new Error(`找不到 ${selector}`);
  }
  return el;
}

function click(el: Element): void {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

function change(el: Element): void {
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function keydown(
  el: Element,
  key: string,
  options: { ctrlKey?: boolean; metaKey?: boolean } = {},
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ctrlKey: options.ctrlKey === true,
    metaKey: options.metaKey === true,
  });
  el.dispatchEvent(event);
  return event;
}

describe("button", () => {
  it("画成原生按钮：class / data-type / data-handler 都在", () => {
    const mounted = render(node("button", { text: "确定", on_click: "a:1:0" }));
    const button = query<HTMLButtonElement>(mounted, "button");

    expect(button.className).toBe("omora-button");
    expect(button.dataset.type).toBe("button");
    expect(button.dataset.handler).toBe("a:1:0");
    expect(button.type).toBe("button");
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe("确定");
  });

  it("点一下把空载荷交给 handler", () => {
    const mounted = render(node("button", { text: "确定", on_click: "a:1:0" }));

    click(query(mounted, "button"));

    expect(mounted.events).toEqual([{ handler: "a:1:0", payload: {} }]);
  });

  it("没有 handler 就禁用、不画 data-handler，点了也不发事件", () => {
    const mounted = render(node("button", { text: "确定" }));
    const button = query<HTMLButtonElement>(mounted, "button");

    expect(button.disabled).toBe(true);
    expect(button.hasAttribute("data-handler")).toBe(false);
    click(button);
    expect(mounted.events).toEqual([]);
  });

  it("ghost variant 只影响样子", () => {
    const mounted = render(node("button", { text: "取消", variant: "ghost", on_click: "a:1:1" }));

    expect(query(mounted, "button").className).toBe("omora-button omora-button--ghost");
  });

  it("update 原地换文字与 handler，不换元素", () => {
    const mounted = render(node("button", { text: "甲", on_click: "a:1:0" }, [], "b"));
    const before = query<HTMLButtonElement>(mounted, "button");

    mounted.render(node("button", { text: "乙", on_click: "a:1:1" }, [], "b"));

    const after = query<HTMLButtonElement>(mounted, "button");
    expect(after).toBe(before);
    expect(after.textContent).toBe("乙");
    expect(after.dataset.handler).toBe("a:1:1");
  });

  it("node.events 优先于 props.on_click（legacy 事件入口）", () => {
    const source: Node = {
      type: "button",
      props: { text: "走", on_click: "old:1" },
      children: [],
      events: { click: "new:1" },
    };
    expect(handlerOf(source, "click")).toBe("new:1");
    const mounted = render(source);

    click(query(mounted, "button"));

    expect(mounted.events).toEqual([{ handler: "new:1", payload: {} }]);
  });

  it("卸载后监听撤销，旧元素再点不发事件", () => {
    const mounted = render(node("button", { text: "确定", on_click: "a:1:0" }, [], "b"));
    const button = query<HTMLButtonElement>(mounted, "button");

    mounted.destroy();
    click(button);

    expect(mounted.events).toEqual([]);
    expect(button.isConnected).toBe(false);
  });
});

describe("input", () => {
  it("画成一行输入：+ / 回车提示只在没有预填时出现", () => {
    const mounted = render(node("input", { placeholder: "记一笔", on_submit: "a:2:0" }));
    const wrapper = query(mounted, ".omora-capture");
    const field = query<HTMLInputElement>(mounted, "input.omora-capture-input");

    expect(wrapper.dataset.type).toBe("input");
    expect(field.placeholder).toBe("记一笔");
    expect(field.value).toBe("");
    expect(wrapper.querySelector(".omora-capture-plus")?.textContent).toBe("+");
    expect(wrapper.querySelector(".omora-capture-hint")?.textContent).toBe("回车");
  });

  it("有 value 就预填，不画 + / 回车", () => {
    const mounted = render(node("input", { value: "旧名字", on_submit: "a:2:0" }));

    expect(query<HTMLInputElement>(mounted, "input").value).toBe("旧名字");
    expect(mounted.root.querySelector(".omora-capture-plus")).toBeNull();
    expect(mounted.root.querySelector(".omora-capture-hint")).toBeNull();
  });

  it("回车把 trim 后的值交回去，然后清空自己", () => {
    const mounted = render(node("input", { placeholder: "记一笔", on_submit: "a:2:0" }));
    const field = query<HTMLInputElement>(mounted, "input");
    field.value = "  买牛奶  ";

    const event = keydown(field, "Enter");

    expect(event.defaultPrevented).toBe(false);
    expect(mounted.events).toEqual([{ handler: "a:2:0", payload: { value: "买牛奶" } }]);
    expect(field.value).toBe("");
  });

  it("回车空格子不提交，普通按键也不提交", () => {
    const mounted = render(node("input", { on_submit: "a:2:0" }));
    const field = query<HTMLInputElement>(mounted, "input");

    keydown(field, "Enter");
    field.value = "有字";
    keydown(field, "a");

    expect(mounted.events).toEqual([]);
  });

  it("update 时数据换了，聚焦中不覆盖用户草稿", () => {
    const mounted = render(node("input", { value: "旧", on_submit: "a:2:0" }, [], "i"));
    const field = query<HTMLInputElement>(mounted, "input");
    field.focus();
    field.value = "用户打的";

    mounted.render(node("input", { value: "新", on_submit: "a:2:0" }, [], "i"));

    expect(query(mounted, "input.omora-capture-input")).toBe(field);
    expect(field.value).toBe("用户打的");
  });

  it("没聚焦时数据变了就写进输入框", () => {
    const mounted = render(node("input", { value: "旧" }, [], "i"));
    const field = query<HTMLInputElement>(mounted, "input");

    mounted.render(node("input", { value: "新" }, [], "i"));

    expect(field.value).toBe("新");
  });

  it("清掉预填后 + / 回车提示回来", () => {
    const mounted = render(node("input", { value: "旧" }, [], "i"));

    mounted.render(node("input", {}, [], "i"));

    expect(mounted.root.querySelector(".omora-capture-plus")).not.toBeNull();
    expect(mounted.root.querySelector(".omora-capture-hint")).not.toBeNull();
    expect(query<HTMLInputElement>(mounted, "input").value).toBe("");
  });

  it("卸载后回车不再发事件", () => {
    const mounted = render(node("input", { on_submit: "a:2:0" }, [], "i"));
    const field = query<HTMLInputElement>(mounted, "input");

    mounted.destroy();
    field.value = "买牛奶";
    keydown(field, "Enter");

    expect(mounted.events).toEqual([]);
  });
});

function samples(): Node[] {
  return [
    node("button", { text: "确定", on_click: "a:0:0" }),
    node("input", { placeholder: "记一笔", on_submit: "a:0:1" }),
  ];
}

describe("注册表", () => {
  it("输入类 kind 都从注册表画出来，没有未知组件", () => {
    for (const sample of samples()) {
      const mounted = render(sample);
      expect(mounted.root.querySelector(".omora-unknown")).toBeNull();
      expect(mounted.root.querySelector(`[data-type="${sample.type}"]`)).not.toBeNull();
    }
  });

  it("卸载后每个 kind 的元素都从容器移除", () => {
    for (const sample of samples()) {
      const mounted = mount(sample);
      mounted.destroy();
      expect(mounted.root.children).toHaveLength(0);
    }
  });
});
