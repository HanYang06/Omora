import { describe, expect, it } from "vitest";
import {
  MAIN_ID,
  NAV_ID,
  PAGE_ID,
  ROOT_ID,
  buildRootDocument,
  navHandler,
  navNodeId,
} from "../../../src/contract/shell";
import { validateTree } from "../../../src/contract/tree";

const VIEWS = [
  { name: "ideas", title: "灵感", icon: "ideas" },
  { name: "projects", title: "项目" },
];

describe("引擎 root", () => {
  it("形状合法，导航按页列表生成", () => {
    const document = buildRootDocument(VIEWS, "ideas");

    expect(validateTree(document, "document")).toEqual([]);
    expect(document.root.id).toBe(ROOT_ID);
    expect(document.root.kind).toBe("app");

    const nav = document.root.layout[0];
    const main = document.root.layout[1];
    expect(nav?.id).toBe(NAV_ID);
    expect(main?.id).toBe(MAIN_ID);
    expect(main?.layout[0]?.id).toBe(PAGE_ID);

    expect(nav?.layout).toHaveLength(2);
    const first = nav?.layout[0];
    expect(first?.kind).toBe("page-link");
    expect(first?.id).toBe(navNodeId("ideas"));
    expect(first?.settings).toMatchObject({ label: "灵感", route: "/ideas", active: true });
    expect(first?.on).toEqual({ click: navHandler("ideas") });
    expect(nav?.layout[1]?.settings).toMatchObject({ label: "项目", active: false });
  });

  it("id 稳定：同一 key 两次得到同一个 id", () => {
    expect(navNodeId("ideas")).toBe(navNodeId("ideas"));
    expect(navNodeId("ideas")).not.toBe(navNodeId("projects"));
    expect(navNodeId("ideas")).toMatch(/^[0-9a-f]{16}$/);
  });
});
