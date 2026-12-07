// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { ConnectionStatus, JsonObject } from "../../../src/contract/protocol";
import type { Node } from "../../../src/contract/tree_generated";
import { createLogger } from "../../../src/app/log";
import {
  CHANGED_TOPIC,
  ViewSession,
  type ViewConnection,
} from "../../../src/app/tree/view_session";

const VIEWS = [
  { name: "ideas", title: "灵感", icon: "ideas" },
  { name: "projects", title: "项目" },
];

const A = "aaaaaaaaaaaaaaaa";
const P = "cccccccccccccccc";
const P2 = "dddddddddddddddd";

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

function button(text: string): Node {
  return node(A, "button", 10, { settings: { text }, on: { click: "h1" } });
}

function ideasTree(text: string): Node {
  return node(P, "column", 10, { layout: [button(text)] });
}

function projectsTree(text: string): Node {
  return node(P2, "column", 10, {
    layout: [node(A, "text", 10, { chain: P + "." + A, settings: { text } })],
  });
}

interface Call {
  target: string;
  method: string;
  args: JsonObject;
}

class FakeConnection implements ViewConnection {
  readonly calls: Call[] = [];
  readonly subscriptions: string[][] = [];
  readonly listeners = new Map<string, (payload: JsonObject) => void>();
  frames: unknown[] = [];
  private status: ((status: ConnectionStatus) => void) | null = null;

  constructor(
    private readonly trees: Record<string, unknown>,
    private readonly views = VIEWS,
  ) {}

  call(target: string, method: string, args: JsonObject): Promise<unknown> {
    this.calls.push({ target, method, args });
    if (method === "views") {
      return Promise.resolve({ kind: "views", views: this.views });
    }
    if (method === "view") {
      const name = typeof args.name === "string" ? args.name : "";
      return Promise.resolve(this.trees[name]);
    }
    if (method === "event") {
      return Promise.resolve(this.frames.shift());
    }
    return Promise.reject(new Error("unexpected call: " + target + "." + method));
  }

  subscribeStatus(listener: (status: ConnectionStatus) => void): void {
    this.status = listener;
  }

  onEvent(topic: string, listener: (payload: JsonObject) => void): () => void {
    this.listeners.set(topic, listener);
    return () => {
      this.listeners.delete(topic);
    };
  }

  subscribe(topics: string[]): Promise<unknown> {
    this.subscriptions.push(topics);
    return Promise.resolve({ topics });
  }

  connect(): void {
    this.status?.("open");
  }

  emit(topic: string, payload: JsonObject): void {
    this.listeners.get(topic)?.(payload);
  }
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function batch(view: string, update: unknown): JsonObject {
  return { kind: "updates", view, updates: [update] };
}

describe("ViewSession：root 归引擎，插件只交页树", () => {
  it("启动 → ui.views → root → ui.view；导航点击不回 Python", async () => {
    const connection = new FakeConnection({
      ideas: { kind: "tree", root: ideasTree("归档") },
      projects: { kind: "tree", root: projectsTree("项目空") },
    });
    const app = new ViewSession(connection, createLogger({ enabled: false }));
    const container = document.createElement("div");
    document.body.append(container);

    app.mount(container);
    await tick();

    expect(container.querySelectorAll('[data-type="page-link"]')).toHaveLength(2);
    expect(container.textContent).toContain("归档");
    expect(connection.calls.map((call) => call.method)).toEqual(["views", "view"]);
    expect(connection.subscriptions).toContainEqual([CHANGED_TOPIC]);
    expect(container.querySelector('[aria-label="灵感"]')?.getAttribute("aria-current")).toBe(
      "page",
    );

    container.querySelector<HTMLElement>('[aria-label="项目"]')?.click();
    await tick();

    expect(connection.calls.filter((call) => call.method === "event")).toHaveLength(0);
    expect(connection.calls.filter((call) => call.method === "view").at(-1)?.args).toEqual({
      name: "projects",
    });
    expect(container.textContent).toContain("项目空");
    expect(container.querySelector('[aria-label="项目"]')?.getAttribute("aria-current")).toBe(
      "page",
    );

    app.dispose();
    container.remove();
  });

  it("节点更新只换目标子树，兄弟元素不动", async () => {
    const first = ideasTree("归档");
    const second = ideasTree("已归档");
    const connection = new FakeConnection({
      ideas: { kind: "tree", root: first },
    });
    connection.frames = [batch("ideas", { kind: "node", id: A, root: second.layout[0] })];
    const app = new ViewSession(connection, createLogger({ enabled: false }));
    const container = document.createElement("div");
    document.body.append(container);

    app.mount(container);
    await tick();
    const navBefore = container.querySelector('[aria-label="灵感"]');
    const before = container.querySelector<HTMLElement>('[data-node-id="' + A + '"]');

    before?.click();
    await tick();

    expect(connection.calls.find((call) => call.method === "event")?.args).toEqual({
      handler: "h1",
      payload: {},
    });
    expect(container.querySelector('[aria-label="灵感"]')).toBe(navBefore);
    expect(container.querySelector('[data-node-id="' + A + '"]')?.textContent).toBe("已归档");

    app.dispose();
    container.remove();
  });

  it("ui.changed 推同一套更新，非当前页的批被忽略", async () => {
    const connection = new FakeConnection({
      ideas: { kind: "tree", root: ideasTree("归档") },
    });
    const app = new ViewSession(connection, createLogger({ enabled: false }));
    const container = document.createElement("div");
    document.body.append(container);

    app.mount(container);
    await tick();

    connection.emit(
      CHANGED_TOPIC,
      batch("projects", { kind: "node", id: A, root: button("别的页") }),
    );
    await tick();
    expect(container.textContent).toContain("归档");

    connection.emit(CHANGED_TOPIC, batch("ideas", { kind: "node", id: A, root: button("推送") }));
    await tick();
    expect(container.textContent).toContain("推送");

    app.dispose();
    container.remove();
  });
});
