// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { Document, Node } from "../../../src/contract/tree_generated";
import { validateTree } from "../../../src/contract/tree";
import type { Kind, RenderContext } from "../../../src/renderer/types";
import { cssClassOf } from "../../../src/app/tree/node_css";
import { createTreeKindRenderer, mountTreeDocument } from "../../../src/app/tree/tree_renderer";

const ROOT = "aaaaaaaaaaaaaaaa";
const PAGE = "bbbbbbbbbbbbbbbb";
const FIRST = "cccccccccccccccc";
const SECOND = "dddddddddddddddd";

function node(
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

function docOf(children: Node[]): Document {
  const chain = ROOT + "." + PAGE;
  return {
    schema: "dendro.tree/1",
    version: 1,
    root: node(ROOT, ROOT, "app", 0, {
      title: "root",
      layout: [node(PAGE, chain, "column", 10, { layout: children })],
    }),
    pages: [{ id: PAGE, title: "灵感", route: "/ideas" }],
    active: PAGE,
    data: {},
  };
}

function context(): RenderContext {
  return {
    event: () => undefined,
    loadMedia: () => Promise.reject(new Error("测试里没有媒体")),
    cleanup: () => undefined,
  };
}

function styleCount(): number {
  return document.querySelectorAll("style[data-omora-css]").length;
}

beforeEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe("节点 css", () => {
  it("挂载后按内容注入一条作用域规则；同一段 css 只注入一次", () => {
    const chain = ROOT + "." + PAGE;
    const first = node(FIRST, chain + "." + FIRST, "text", 10, {
      settings: { text: "甲" },
      css: "color: red",
    });
    const second = node(SECOND, chain + "." + SECOND, "text", 20, {
      settings: { text: "乙" },
      css: "color: red",
    });

    const runtime = mountTreeDocument(document.body, docOf([first, second]), context());

    expect(styleCount()).toBe(1);
    const style = document.querySelector<HTMLStyleElement>("style[data-omora-css]");
    expect(style?.textContent).toContain("color: red");
    const className = cssClassOf("color: red");
    for (const id of [FIRST, SECOND]) {
      const el = document.querySelector<HTMLElement>('[data-node-id="' + id + '"]');
      expect(el?.classList.contains(className)).toBe(true);
    }

    runtime.dispose();
    expect(styleCount()).toBe(0);
  });

  it("css 变了换规则；卸载时移除最后一条引用", () => {
    const kind: Kind = { create: () => document.createElement("div") };
    const renderer = createTreeKindRenderer(kind, context());
    const base = node(FIRST, FIRST, "text", 10, { css: "color: red" });

    const mounted = renderer.mount(base);
    const el = mounted.output as HTMLElement;
    expect(el.classList.contains(cssClassOf("color: red"))).toBe(true);

    renderer.update({ ...base, css: "color: blue" }, el);
    expect(el.classList.contains(cssClassOf("color: red"))).toBe(false);
    expect(el.classList.contains(cssClassOf("color: blue"))).toBe(true);
    expect(styleCount()).toBe(1);

    renderer.unmount({ ...base, css: "color: blue" }, el);
    expect(styleCount()).toBe(0);
  });

  it("非法 css 在形状校验里被拒，码是 E-TREE-CSS", () => {
    const bad = node(FIRST, FIRST, "text", 10, {
      css: "color: red; } body { color: blue",
    });

    const diagnostics = validateTree(bad, "node");

    expect(diagnostics[0]?.code).toBe("E-TREE-CSS");
    expect(diagnostics[0]?.path).toBe("/css");
  });
});
