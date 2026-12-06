import { describe, expect, it } from "vitest";
import type { Node } from "../../../src/contract/tree_generated";
import { TreeRuntime } from "../../../src/engine/tree/runtime";
import { fakeHarness } from "../../engine/tree/test_fixtures";
import { PAGE_ID, buildRootDocument, navNodeId } from "../../../src/contract/shell";
import {
  MissingTargetError,
  applyPage,
  applyUpdateBatch,
  newUpdateState,
} from "../../../src/app/tree/view_updates";

const VIEWS = [
  { name: "ideas", title: "灵感", icon: "ideas" },
  { name: "projects", title: "项目" },
];

const A = "aaaaaaaaaaaaaaaa";
const B = "bbbbbbbbbbbbbbbb";
const P = "cccccccccccccccc";
const COL = "dddddddddddddddd";
const T = "eeeeeeeeeeeeeeee";

function node(id: string, kind: string, order: number, over: Partial<Node> = {}): Node {
  return {
    id,
    chain: id,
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

function text(id: string, value: string): Node {
  return node(id, "text", 10, { settings: { text: value } });
}

function pageTwoTexts(a: string, b: string): Node {
  const first = node(A, "text", 10, { chain: P + "." + A, settings: { text: a } });
  const second = node(B, "text", 20, { chain: P + "." + B, settings: { text: b } });
  return node(P, "column", 10, { layout: [first, second] });
}

function harness() {
  const harness = fakeHarness({ kinds: ["app", "column", "page-link", "text"] });
  const runtime = new TreeRuntime({ host: harness.host, renderers: harness.renderers });
  const mounted = runtime.mount(buildRootDocument(VIEWS, "ideas"));
  if (!mounted.ok) {
    throw new Error("root 挂载失败: " + JSON.stringify(mounted.diagnostics));
  }
  return { harness, runtime };
}

function find(node: Node, id: string): Node | undefined {
  if (node.id === id) {
    return node;
  }
  for (const child of node.layout) {
    const found = find(child, id);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

describe("页树 / 节点 / 数据落到 root", () => {
  it("页树挂进页面容器，chain 由引擎补前缀", () => {
    const { runtime } = harness();
    const state = newUpdateState();

    applyPage(runtime, { kind: "tree", root: pageTwoTexts("一", "二") }, VIEWS, "ideas", state);

    const page = find(runtime.document!.root, PAGE_ID);
    expect(page?.layout).toHaveLength(1);
    const content = page?.layout[0];
    expect(content?.id).toBe(P);
    expect(content?.chain).toBe(page?.chain + "." + P);
    expect(find(content!, A)?.chain).toBe(content?.chain + "." + A);
    expect(find(runtime.document!.root, A)?.settings.text).toBe("一");
  });

  it("节点更新只换目标子树，兄弟没有渲染调用", () => {
    const { runtime, harness: fake } = harness();
    const state = newUpdateState();
    applyPage(runtime, { kind: "tree", root: pageTwoTexts("一", "二") }, VIEWS, "ideas", state);
    fake.resetCalls();

    applyUpdateBatch(
      runtime,
      {
        kind: "updates",
        view: "ideas",
        updates: [{ kind: "node", id: A, root: text(A, "新") }],
      },
      state,
    );

    expect(find(runtime.document!.root, A)?.settings.text).toBe("新");
    expect(find(runtime.document!.root, B)?.settings.text).toBe("二");
    expect(fake.rendererOps(B)).toEqual([]);
    expect(fake.rendererOps(A)).toContain("mount");
  });

  it("找不到节点 / 想换引擎节点都报 MissingTarget", () => {
    const { runtime } = harness();
    const state = newUpdateState();
    applyPage(runtime, { kind: "tree", root: pageTwoTexts("一", "二") }, VIEWS, "ideas", state);

    expect(() =>
      applyUpdateBatch(
        runtime,
        {
          kind: "updates",
          view: "ideas",
          updates: [{ kind: "node", id: "ffffffffffffffff", root: text("ffffffffffffffff", "x") }],
        },
        state,
      ),
    ).toThrow(MissingTargetError);

    expect(() =>
      applyUpdateBatch(
        runtime,
        {
          kind: "updates",
          view: "ideas",
          updates: [{ kind: "node", id: PAGE_ID, root: text(PAGE_ID, "x") }],
        },
        state,
      ),
    ).toThrow(MissingTargetError);
  });

  it("切页换页面子树并改导航 active", () => {
    const { runtime } = harness();
    const state = newUpdateState();
    applyPage(runtime, { kind: "tree", root: pageTwoTexts("一", "二") }, VIEWS, "ideas", state);

    const projects = node(P, "column", 10, { layout: [text(A, "项目空")] });
    applyPage(runtime, { kind: "tree", root: projects }, VIEWS, "projects", state);

    const nav = find(runtime.document!.root, navNodeId("ideas"));
    expect(nav?.settings.active).toBe(false);
    expect(find(runtime.document!.root, navNodeId("projects"))?.settings.active).toBe(true);
    expect(find(runtime.document!.root, A)?.settings.text).toBe("项目空");
  });

  it("数据更新写进文档，集合实例被展开", () => {
    const { runtime, harness: fake } = harness();
    const state = newUpdateState();
    const template = node(T, "text", 10, { bind: { text: "item.title" } });
    const collection = node(COL, "column", 10, {
      collection: { source: "ideas", key: "id", templates: { item: template } },
    });

    applyPage(
      runtime,
      {
        kind: "tree",
        root: collection,
        data: { ideas: { items: [{ id: "1", template: "item", title: "一" }] } },
      },
      VIEWS,
      "ideas",
      state,
    );

    const data = runtime.document!.data.ideas as { items: Array<{ title: string }> };
    expect(data.items[0]?.title).toBe("一");
    expect(fake.rendererCalls.some((call) => call.id === COL + "#1")).toBe(true);

    fake.resetCalls();
    applyUpdateBatch(
      runtime,
      {
        kind: "updates",
        view: "ideas",
        updates: [
          {
            kind: "data",
            source: "ideas",
            items: [{ id: "1", template: "item", title: "二" }],
          },
        ],
      },
      state,
    );

    const next = runtime.document!.data.ideas as { items: Array<{ title: string }> };
    expect(next.items[0]?.title).toBe("二");
    expect(fake.rendererOps(COL + "#1")).toEqual(["update"]);
  });
});
