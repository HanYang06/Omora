// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildViewDocument,
  type TreeBuildInput,
  type TreeViewInput,
} from "../../../src/build/tree/artifacts";
import type { Document } from "../../../src/contract/tree_generated";
import type { RenderContext } from "../../../src/renderer/types";
import { mountTreeDocument } from "../../../src/app/tree/tree_renderer";

// jsdom 下 Vite 会把 new URL(..., import.meta.url) 改写成 dev server 地址，用 node:path。
const HERE = dirname(fileURLToPath(import.meta.url));
const INPUT_PATH = resolve(HERE, "../../../src/generated/static-tree.json");

function ideasInput(): TreeBuildInput {
  return JSON.parse(readFileSync(INPUT_PATH, "utf8")) as TreeBuildInput;
}

function ideasView(): { input: TreeBuildInput; view: TreeViewInput } {
  const input = ideasInput();
  const view = input.views.find((candidate) => candidate.name === "ideas");
  if (view === undefined) {
    throw new Error("生成输入里没有 ideas 视图");
  }
  return { input, view };
}

function ideasDocument(): Document {
  const { input, view } = ideasView();
  return buildViewDocument(input.views, view);
}

function context(): RenderContext {
  return {
    event: () => undefined,
    loadMedia: () => Promise.reject(new Error("测试不加载媒体")),
    cleanup: () => undefined,
  };
}

describe("真实页面：视图输入 → V1 文档 → DOM", () => {
  it("把 ideas 的空态结构挂出来：app / 导航 / 页面内容都在", () => {
    const container = document.createElement("div");
    document.body.append(container);

    const runtime = mountTreeDocument(container, ideasDocument(), context());

    expect(runtime.mounted).toBe(true);
    expect(container.querySelector('[data-type="app"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-type="page-link"]').length).toBe(4);
    expect(container.textContent).toContain("灵感");
    expect(container.textContent).toContain("还没有灵感。");
    expect(runtime.diagnostics).toEqual([]);

    runtime.dispose();
    container.remove();
  });

  it("视图输入生成的文档有页面侧表，active 指向页面容器", () => {
    const doc = ideasDocument();

    expect(doc.pages).toHaveLength(1);
    expect(doc.active).toBe(doc.pages[0]?.id);
    expect(doc.data).toHaveProperty("ideas.feed");

    const container = document.createElement("div");
    document.body.append(container);
    const runtime = mountTreeDocument(container, doc, context());

    expect(runtime.mounted).toBe(true);
    expect(container.querySelector('[data-type="app"]')).not.toBeNull();
    expect(container.textContent).toContain("还没有灵感。");

    runtime.dispose();
    container.remove();
  });
});
