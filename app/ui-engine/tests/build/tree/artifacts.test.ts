import { describe, expect, it } from "vitest";
import type { Document, Node } from "../../../src/contract/tree_generated";
import {
  TREE_ARTIFACT_FORMAT,
  TREE_BUILD_FORMAT,
  artifactFile,
  buildTreeArtifacts,
  countNodes,
  type TreeBuildInput,
  type TreeViewInput,
} from "../../../src/build/tree/artifacts";

const TEXT = "eeeeeeeeeeeeeeee";
const TEMPLATE = "ffffffffffffffff";

function node(id: string, order: number, over: Partial<Node> = {}): Node {
  return {
    id,
    chain: id,
    kind: "text",
    order,
    layout: [],
    settings: {},
    bind: {},
    on: {},
    emit: {},
    ...over,
  };
}

function view(name = "ideas", over: Partial<Node> = {}): TreeViewInput {
  return {
    name,
    title: name === "ideas" ? "灵感" : "项目",
    route: "/" + name,
    root: node(TEXT, 10, { settings: { text: "空" }, ...over }),
  };
}

function input(views: TreeViewInput[] = [view()]): TreeBuildInput {
  return { format: TREE_BUILD_FORMAT, default: views[0]?.name ?? "ideas", views };
}

function walk(node: Node): Node[] {
  return [node, ...node.layout.flatMap(walk)];
}

describe("buildTreeArtifacts：每页一份文档 + manifest", () => {
  it("按页拆文件：一页一个 doc，manifest 指过去", () => {
    const result = buildTreeArtifacts(input([view("ideas"), view("projects")]));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.documents.map((document) => document.file)).toEqual([
      "tree/pages/ideas.json",
      "tree/pages/projects.json",
    ]);
    expect(result.manifest.format).toBe(TREE_ARTIFACT_FORMAT);
    expect(result.manifest.default).toBe("ideas");
    expect(result.manifest.pages.map((page) => page.name)).toEqual(["ideas", "projects"]);
    expect(result.manifestJson).toContain('"tree/pages/ideas.json"');
  });

  it("文档里有引擎 root、导航与页树挂载后的节点", () => {
    const result = buildTreeArtifacts(input());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const document = JSON.parse(result.documents[0]?.json ?? "{}") as Document;
    const ids = walk(document.root).map((entry) => entry.id);
    expect(ids).toContain(TEXT);
    expect(document.root.kind).toBe("app");
    expect(document.pages).toHaveLength(1);
    expect(document.active).toBe(document.pages[0]?.id);
    expect(document.data).toEqual({});
  });

  it("hash 是 16 位十六进制，节点数按 layout 统计", () => {
    const result = buildTreeArtifacts(input());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const document = result.documents[0];
    expect(document?.hash).toMatch(/^[0-9a-f]{16}$/);
    // app + nav + page-link + main + page + 内容
    expect(document?.nodes).toBe(6);
    expect(countNodes(node(TEXT, 10))).toBe(1);
  });

  it("两份相同输入得到同一批文件名与 hash", () => {
    const first = buildTreeArtifacts(input());
    const second = buildTreeArtifacts(input());

    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.documents[0]?.hash).toBe(second.documents[0]?.hash);
    expect(first.manifestJson).toBe(second.manifestJson);
  });
});

describe("buildTreeArtifacts：kind 存在性", () => {
  const known = new Set(["app", "column", "page-link", "text"]);

  it("未知 kind -> E-TREE-KIND，带节点路径，构建失败", () => {
    const result = buildTreeArtifacts(input([view("ideas", { kind: "mystery" })]), {
      kinds: known,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    const diagnostic = result.diagnostics.find((entry) => entry.code === "E-TREE-KIND");
    expect(diagnostic?.path).toBe("views[0].root/layout[1]/layout[0]/layout[0]/kind");
    expect(diagnostic?.message).toContain("mystery");
  });

  it("全部 kind 都有实现时不报错", () => {
    expect(buildTreeArtifacts(input(), { kinds: known }).ok).toBe(true);
  });

  it("collection.templates 里的 kind 也要有实现", () => {
    const template = node(TEMPLATE, 10, { kind: "mystery" });
    const root = node(TEXT, 10, {
      kind: "column",
      collection: { source: "ideas.feed", key: "id", templates: { item: template } },
    });

    const result = buildTreeArtifacts(
      input([{ name: "ideas", title: "灵感", route: "/ideas", root }]),
      { kinds: known },
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics.map((entry) => entry.path)).toContain(
      "views[0].root/layout[1]/layout[0]/layout[0]/collection/templates/item/kind",
    );
  });
});

describe("buildTreeArtifacts：失败不产半套产物", () => {
  it("节点形状不对：报 E-TREE-ID，路径带视图下标", () => {
    const result = buildTreeArtifacts(input([view("ideas", { id: "nope" })]));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain("E-TREE-ID");
    expect(result.diagnostics[0]?.path.startsWith("views[0].root")).toBe(true);
  });

  it("重复视图名：E-BUILD-INPUT，不进入组合", () => {
    const result = buildTreeArtifacts(input([view("ideas"), view("ideas")]));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["E-BUILD-INPUT"]);
  });

  it("format 不对：E-BUILD-INPUT", () => {
    const result = buildTreeArtifacts({ ...input(), format: "omora.view.build/0" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.path).toBe("format");
  });

  it("default 不在视图里：E-BUILD-INPUT", () => {
    const result = buildTreeArtifacts({ ...input(), default: "missing" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.path).toBe("default");
  });

  it("空视图：E-BUILD-INPUT", () => {
    const result = buildTreeArtifacts({ format: TREE_BUILD_FORMAT, default: "ideas", views: [] });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics.some((diagnostic) => diagnostic.path === "views")).toBe(true);
  });
});

describe("buildTreeArtifacts：kind settings 只出 warning", () => {
  it("拼错 settings 键：产物照出，warning 带视图下标与字段路径", () => {
    const root = node(TEXT, 10, { settings: { text: "空", toon: "muted" } });

    const result = buildTreeArtifacts(
      input([{ name: "ideas", title: "灵感", route: "/ideas", root }]),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toEqual([
      {
        code: "W-TREE-SETTING",
        path: "views[0].root/layout[1]/layout[0]/layout[0]/settings/toon",
        message: 'kind "text" 不认识 settings.toon',
      },
    ]);
    expect(result.documents).toHaveLength(1);
  });

  it("干净的页面：warnings 为空", () => {
    const result = buildTreeArtifacts(input());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toEqual([]);
  });
});

describe("artifactFile", () => {
  it("文件路径固定为 tree/pages/<name>.json", () => {
    expect(artifactFile("ideas")).toBe("tree/pages/ideas.json");
  });
});
