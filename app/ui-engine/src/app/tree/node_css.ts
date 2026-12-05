/**
 * 节点 `css`：只收声明块，按内容 hash 去重成一条作用域规则。
 *
 * schema 已经把语法收窄成"没有花括号 / at-rule / url()"的声明，所以注入是安全的：
 * 文本逃不出 `.omora-css-<hash> { … }`，也不需要遍历 DOM 找作用域。
 * 同一段 css 被多个节点（含集合实例）共享同一条规则，按引用计数装卸。
 */

const HASH_SEED = 0x811c9dc5;
const HASH_PRIME = 0x01000193;

interface CssEntry {
  readonly style: HTMLStyleElement;
  count: number;
}

const entries = new Map<string, CssEntry>();

/** FNV-1a 32 位：只用来给同一段 css 起稳定类名，不承担安全职责。 */
export function cssClassOf(css: string): string {
  let value = HASH_SEED;
  for (let index = 0; index < css.length; index += 1) {
    value ^= css.charCodeAt(index);
    value = Math.imul(value, HASH_PRIME) >>> 0;
  }
  return "omora-css-" + value.toString(16).padStart(8, "0");
}

function acquire(css: string): string {
  const name = cssClassOf(css);
  const existing = entries.get(name);
  if (existing !== undefined) {
    existing.count += 1;
    return name;
  }
  const style = document.createElement("style");
  style.dataset.omoraCss = name;
  style.textContent = "." + name + " {" + css + "\n}";
  document.head.append(style);
  entries.set(name, { style, count: 1 });
  return name;
}

function release(name: string): void {
  const entry = entries.get(name);
  if (entry === undefined) {
    return;
  }
  entry.count -= 1;
  if (entry.count > 0) {
    return;
  }
  entry.style.remove();
  entries.delete(name);
}

/** 把节点 css 挂到元素上；返回类名，卸载时用它撤销。空 / 未给返回 undefined。 */
export function attachNodeCss(el: HTMLElement, css: string | undefined): string | undefined {
  if (css === undefined || css.trim() === "") {
    return undefined;
  }
  const name = acquire(css);
  el.classList.add(name);
  return name;
}

/** 撤销一次 attach；最后一个引用撤掉时移除规则。 */
export function detachNodeCss(el: HTMLElement, name: string | undefined): void {
  if (name === undefined) {
    return;
  }
  el.classList.remove(name);
  release(name);
}
