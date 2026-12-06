/**
 * 引擎持有 root 的主会话：连上 → `ui.views` → 建 root → `ui.view(name)` 挂页。
 *
 * 事件走 `ui.event`，回包是一批更新（页树 / 节点 / 数据）；异步变化走 `ui.changed`，
 * 形状相同。导航点击是本地 handler（`engine:nav:<name>`），不回 Python。
 *
 * 失败保留旧树；节点找不到时重拉当前页一次。所有帧串行处理，避免两批更新交错。
 */

import type { ConnectionStatus, JsonObject } from "../../contract/protocol";
import { parseUpdateBatch, parseViewList, parseViewTree, type ViewInfo } from "../../contract/view";
import type { TreeRuntime } from "../../engine/tree/runtime";
import { fetchMedia } from "../../platform/media";
import type { RenderContext } from "../../renderer/types";
import { CallError } from "../connection";
import type { Logger } from "../log";
import { buildRootDocument, isNavHandler, navNameOf } from "../../contract/shell";
import { mountTreeDocument } from "./tree_renderer";
import {
  applyPage,
  applyUpdateBatch,
  MissingTargetError,
  newUpdateState,
  type UpdateState,
} from "./view_updates";

/** Python 推异步变化的 topic。 */
export const CHANGED_TOPIC = "ui.changed";

/** 主会话只需要连接的几件事；`Connection` 结构上满足它，测试可以打桩。 */
export interface ViewConnection {
  call(target: string, method: string, args: JsonObject): Promise<unknown>;
  subscribeStatus(listener: (status: ConnectionStatus) => void): void;
  onEvent(topic: string, listener: (payload: JsonObject) => void): () => void;
  subscribe(topics: string[]): Promise<unknown>;
  connect(): void;
}

/** 主会话的宿主钩子：首帧前的一次性准备（例如上报设备）。 */
export interface ViewSessionOptions {
  readonly prepare?: () => Promise<void>;
}

export class ViewSession {
  private runtime: TreeRuntime | null = null;
  private host: HTMLElement | null = null;
  private container: HTMLElement | null = null;
  private views: ViewInfo[] = [];
  private current: string | null = null;
  private readonly state: UpdateState = newUpdateState();
  private queue: Promise<void> = Promise.resolve();
  private loading = false;
  private subscribed = false;
  private prepared = false;
  private offPush: (() => void) | null = null;
  private readonly log: Logger;

  constructor(
    private readonly connection: ViewConnection,
    logger: Logger,
    private readonly options: ViewSessionOptions = {},
  ) {
    this.log = logger.child("view");
  }

  mount(container: HTMLElement): void {
    this.container = container;
    container.replaceChildren();
    const host = document.createElement("div");
    host.className = "dendro-live-host";
    container.append(host);
    this.host = host;
    this.offPush = this.connection.onEvent(CHANGED_TOPIC, (payload) => {
      this.enqueue(() => this.applyFrame(payload));
    });
    this.connection.subscribeStatus((status) => {
      if (status === "open") {
        void this.load();
      }
    });
    this.connection.connect();
  }

  dispose(): void {
    this.offPush?.();
    this.offPush = null;
    this.runtime?.dispose();
    this.runtime = null;
    this.container?.replaceChildren();
    this.container = null;
    this.host = null;
    this.views = [];
    this.current = null;
  }

  private async load(): Promise<void> {
    if (this.loading || this.host === null) {
      return;
    }
    this.loading = true;
    const host = this.host;
    try {
      if (!this.subscribed) {
        this.subscribed = true;
        try {
          await this.connection.subscribe([CHANGED_TOPIC]);
        } catch (error) {
          this.log.warning("view.subscribe.failed", { err: textOf(error) });
        }
      }
      if (!this.prepared) {
        this.prepared = true;
        try {
          await this.options.prepare?.();
        } catch (error) {
          this.log.error("view.prepare.failed", { err: textOf(error) });
        }
      }
      const list = parseViewList(await this.connection.call("ui", "views", {}));
      if (list === null || list.views.length === 0) {
        throw new Error("ui.views 没有返回视图");
      }
      const active = list.views[0]?.name;
      if (active === undefined) {
        throw new Error("ui.views 的第一个视图没有名字");
      }
      this.views = list.views;
      this.runtime = mountTreeDocument(host, buildRootDocument(this.views, active), this.context());
      this.current = active;
      await this.open(active);
    } catch (error) {
      if (error instanceof CallError && error.code === "unknown_method") {
        this.log.error("view.unavailable", { method: "ui.views" });
        host.textContent = "引擎接口不可用：Python 端没有 ui.views";
        return;
      }
      const text = textOf(error);
      this.log.error("view.load.failed", { err: text });
      host.textContent = "界面加载失败：" + text;
    } finally {
      this.loading = false;
    }
  }

  /** 拉当前页的树并整页换上；导航 active 一起改。 */
  private async open(name: string): Promise<void> {
    if (this.runtime === null) {
      throw new Error("root 还没挂载");
    }
    const tree = parseViewTree(await this.connection.call("ui", "view", { name }));
    if (tree === null) {
      throw new Error("ui.view 返回的不是页树");
    }
    applyPage(this.runtime, tree, this.views, name, this.state);
    this.current = name;
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(task).catch((error: unknown) => {
      this.log.error("view.frame.failed", { err: textOf(error) });
    });
  }

  private async dispatch(handler: string, payload: JsonObject | undefined): Promise<void> {
    const frame = await this.connection.call("ui", "event", {
      handler,
      payload: payload ?? {},
    });
    await this.applyFrame(frame);
  }

  private async applyFrame(frame: unknown): Promise<void> {
    const batch = parseUpdateBatch(frame);
    if (batch === null) {
      throw new Error("ui.event / ui.changed 返回的不是更新批");
    }
    if (batch.view !== this.current) {
      return;
    }
    if (this.runtime === null) {
      throw new Error("树还没挂载");
    }
    try {
      applyUpdateBatch(this.runtime, batch, this.state);
    } catch (error) {
      if (error instanceof MissingTargetError) {
        this.log.warning("view.resync", { view: batch.view, id: error.id });
        await this.open(batch.view);
        return;
      }
      throw error;
    }
  }

  private context(): RenderContext {
    return {
      event: (handler: string, payload?: JsonObject) => {
        if (isNavHandler(handler)) {
          this.navigate(navNameOf(handler));
          return;
        }
        this.enqueue(() => this.dispatch(handler, payload));
      },
      loadMedia: (media: string) =>
        fetchMedia((target, method, args) => this.connection.call(target, method, args), media),
      cleanup: () => undefined,
    };
  }

  private navigate(name: string): void {
    if (name === this.current) {
      return;
    }
    this.enqueue(() => this.open(name));
  }
}

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
