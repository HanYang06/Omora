import { describe, expect, it } from "vitest";
import type { Node } from "../../../src/contract/tree_generated";
import { checkTreeSettings } from "../../../src/build/tree/kind_check";

function node(kind: string, over: Partial<Node> = {}): Node {
  return {
    id: "1111111111111111",
    chain: "1111111111111111",
    kind,
    order: 10,
    layout: [],
    settings: {},
    bind: {},
    on: {},
    emit: {},
    ...over,
  };
}

describe("checkTreeSettings：settings 契约", () => {
  it("键与类型都对：没有 warning", () => {
    const root = node("text", { settings: { text: "空", kind: "muted" } });

    expect(checkTreeSettings(root)).toEqual([]);
  });

  it("拼错的键与错类型：各一条 W-TREE-SETTING，path 指到字段", () => {
    const root = node("text", { settings: { text: 1, toon: "muted" } });

    expect(checkTreeSettings(root)).toEqual([
      {
        code: "W-TREE-SETTING",
        path: "root/settings/text",
        message: 'kind "text" 的 settings.text 要 string，拿到 number',
      },
      {
        code: "W-TREE-SETTING",
        path: "root/settings/toon",
        message: 'kind "text" 不认识 settings.toon',
      },
    ]);
  });

  it("引擎内部 kind 不在表里：不查 settings", () => {
    const root = node("app", { settings: { whatever: 1 } });

    expect(checkTreeSettings(root)).toEqual([]);
  });
});

describe("checkTreeSettings：bind 位置与路径", () => {
  it("模板里的 item.<字段> 绑定合法", () => {
    const root = node("column", {
      collection: {
        source: "ideas.feed",
        key: "id",
        templates: { item: node("text", { bind: { text: "item.title" } }) },
      },
    });

    expect(checkTreeSettings(root)).toEqual([]);
  });

  it("模板外的 bind 不会生效：报 W-TREE-BIND", () => {
    const root = node("text", { bind: { text: "item.title" } });

    expect(checkTreeSettings(root)).toEqual([
      {
        code: "W-TREE-BIND",
        path: "root",
        message: "bind 只在 collection.templates 里解析，这个节点的绑定不会生效",
      },
    ]);
  });

  it("绑定路径不是 item.<字段>：报 W-TREE-BIND", () => {
    const root = node("column", {
      collection: {
        source: "ideas.feed",
        key: "id",
        templates: { item: node("text", { bind: { text: "title" } }) },
      },
    });

    expect(checkTreeSettings(root)).toEqual([
      {
        code: "W-TREE-BIND",
        path: "root/collection/templates/item/bind/text",
        message: "bind 路径必须是 item.<字段>",
      },
    ]);
  });

  it("绑到 kind 不认识的 settings：也报 W-TREE-SETTING", () => {
    const root = node("column", {
      collection: {
        source: "ideas.feed",
        key: "id",
        templates: { item: node("text", { bind: { toon: "item.title" } }) },
      },
    });

    expect(checkTreeSettings(root).map((warning) => warning.code)).toEqual(["W-TREE-SETTING"]);
  });
});
