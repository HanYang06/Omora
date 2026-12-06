import { Connection } from "./connection";
import { reportDevicesOnce } from "./device_report";
import { createLogger } from "./log";
import { TreeLiveApp } from "./tree/live";
import { ViewSession } from "./tree/view_session";
import "../styles/styles.css";
import "../styles/media.css";

/** 入口模式：默认 V1 树主会话；`?engine=rooted` 是新协议；其余是内置预览。 */
export type EngineMode = "tree" | "tree-live" | "rooted" | "virtual" | "dialog";

/**
 * 解析入口模式（可单独测试）：
 * - `engine=tree` → V1 构建产物预览（读 `/tree/`，挂 TreeRuntime）；
 * - `engine=virtual` / `engine=dialog` → 组件预览（不连 Python）；
 * - `engine=tree-live` → 旧协议入口（临时回退）；
 * - 其它（含空查询、未知值）→ 引擎持有 root 的主会话。
 */
export function engineMode(search: string): EngineMode {
  const engine = new URLSearchParams(search).get("engine");
  if (engine === "tree") {
    return "tree";
  }
  if (engine === "tree-live") {
    return "tree-live";
  }
  if (engine === "virtual") {
    return "virtual";
  }
  if (engine === "dialog") {
    return "dialog";
  }
  return "rooted";
}

/** 主会话入口：只走 V1 树（连 Python，拉 ui.tree）；不再退回 Slot。 */
function startTreeLive(container: HTMLElement): void {
  const connection = new Connection();
  const logger = createLogger({
    call: (target, method, args) => connection.call(target, method, args),
  });
  const tree = new TreeLiveApp(connection, logger, {
    prepare: () => reportDevicesOnce(connection),
  });
  tree.mount(container);
}

/** 新协议入口：引擎持有 root，插件只交页树（`ui.views` / `ui.view`）。 */
function startRooted(container: HTMLElement): void {
  const connection = new Connection();
  const logger = createLogger({
    call: (target, method, args) => connection.call(target, method, args),
  });
  const session = new ViewSession(connection, logger, {
    prepare: () => reportDevicesOnce(connection),
  });
  session.mount(container);
}

/** 虚拟列表预览：1000 行，验证只挂窗口内的行。 */
function startVirtual(container: HTMLElement): void {
  void import("./virtual_preview")
    .then((preview) => {
      preview.mountVirtualPreview(container);
    })
    .catch((error: unknown) => {
      container.textContent = "虚拟列表预览加载失败：" + String(error);
      console.error("[omora] 虚拟列表预览加载失败:", error);
    });
}

/** 原生 dialog 预览：模态、Esc、焦点都由平台负责。 */
function startDialog(container: HTMLElement): void {
  void import("./dialog_preview")
    .then((preview) => {
      preview.mountDialogPreview(container);
    })
    .catch((error: unknown) => {
      container.textContent = "对话框预览加载失败：" + String(error);
      console.error("[omora] 对话框预览加载失败:", error);
    });
}

/** V1 产物预览也在独立 chunk：读 /tree/ 产物，失败直接把原因写在页面上。 */
function startTree(container: HTMLElement): void {
  void import("./tree/preview")
    .then((preview) => preview.mountTreePreview(container))
    .catch((error: unknown) => {
      const text = error instanceof Error ? error.message : String(error);
      container.textContent = "V1 预览加载失败：" + text;
      console.error("[omora] V1 预览加载失败:", error);
    });
}

/**
 * 启动入口：默认走引擎持有 root 的主会话（连 Python）；`?engine=tree-live` 是旧协议回退，
 * `?engine=tree` / `virtual` / `dialog` 是内置预览，不连 Python。
 *
 * 单独导出便于入口级测试；HTML 加载本模块时 `#root` 一定在。
 */
export function bootstrap(container: HTMLElement, search: string): void {
  const mode = engineMode(search);
  if (mode === "tree") {
    startTree(container);
    return;
  }
  if (mode === "tree-live") {
    startTreeLive(container);
    return;
  }
  if (mode === "virtual") {
    startVirtual(container);
    return;
  }
  if (mode === "dialog") {
    startDialog(container);
    return;
  }
  startRooted(container);
}

// 被测试 / 工具 import 时没有 #root，不能起副作用；真正入口（index.html）一定有。
const container = document.getElementById("root");
if (container !== null) {
  bootstrap(container, window.location.search);
}
