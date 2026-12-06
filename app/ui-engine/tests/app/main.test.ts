// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { engineMode } from "../../src/app/main";

describe("engineMode：默认入口是引擎持有 root 的新协议", () => {
  it("空查询 / 未知值走 rooted，旧协议要显式 tree-live", () => {
    expect(engineMode("")).toBe("rooted");
    expect(engineMode("?engine=rooted")).toBe("rooted");
    expect(engineMode("?engine=slot")).toBe("rooted");
    expect(engineMode("?engine=something")).toBe("rooted");
    expect(engineMode("?engine=tree-live")).toBe("tree-live");
  });

  it("内置预览：构建产物 tree、虚拟列表、原生 dialog", () => {
    expect(engineMode("?engine=tree")).toBe("tree");
    expect(engineMode("?engine=tree&page=ideas")).toBe("tree");
    expect(engineMode("?engine=virtual")).toBe("virtual");
    expect(engineMode("?engine=dialog")).toBe("dialog");
  });
});
