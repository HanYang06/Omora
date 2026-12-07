/** 视觉测试不连 Python：把提交的 fixture 放进引擎缓存，Vite dev 直接读。 */

import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SOURCE = resolve(ROOT, "tests/fixtures/static-tree.json");
const OUT = resolve(ROOT, ".cache/static-tree.json");

mkdirSync(dirname(OUT), { recursive: true });
copyFileSync(SOURCE, OUT);
console.log("[visual] 使用 fixture: " + SOURCE);
