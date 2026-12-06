/**
 * 页树挂载前的 chain 重算：插件只写自己的 id，绝对位置由引擎补。
 *
 * `collection.templates` 的 chain 挂在集合槽下面，和运行时展开的规则一致。
 */

import type { Node } from "./tree_generated";

export function rechainPageTree(
  node: Node,
  parentChain: string,
  order: number | undefined = undefined,
): Node {
  const chain = parentChain + "." + node.id;
  const layout = node.layout.map((child) => rechainPageTree(child, chain));
  let collection = node.collection;
  if (collection?.templates !== undefined) {
    const templates: Record<string, Node> = {};
    for (const [name, template] of Object.entries(collection.templates)) {
      templates[name] = rechainPageTree(template, chain);
    }
    collection = { ...collection, templates };
  }
  return {
    ...node,
    chain,
    order: order === undefined ? node.order : order,
    layout,
    ...(collection === undefined ? {} : { collection }),
  };
}
