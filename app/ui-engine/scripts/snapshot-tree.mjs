/**
 * 引擎的构建期快照：让 Python 把 `ui.views / ui.view` 的结果打到 stdout，由引擎写到
 * 自己的 `.cache/static-tree.json`。
 *
 * 为什么由引擎写：这是引擎的构建中间物，不是 Python 的产物；Python 只提供视图数据。
 * Vite 的 tree 插件读这份缓存，生成 `dist/tree/`。
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const OUT = resolve(HERE, "../.cache/static-tree.json");

function main() {
  let json;
  try {
    json = execFileSync("uv", ["run", "python", "scripts/static_tree.py"], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "inherit"],
    });
  } catch (error) {
    console.error("[snapshot] Python 快照失败：", error instanceof Error ? error.message : error);
    process.exitCode = 1;
    return;
  }
  mkdirSync(dirname(OUT), { recursive: true });
  const tmp = OUT + ".tmp";
  writeFileSync(tmp, json, "utf8");
  renameSync(tmp, OUT);
  console.log(`[snapshot] ${OUT}（${String(json.length)} 字节）`);
}

main();
