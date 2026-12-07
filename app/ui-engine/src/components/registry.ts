import { basicKinds } from "./basic";
import { cardKinds } from "./cards";
import { formKinds } from "./form";
import { layoutKinds } from "./layout";
import { mediaKinds } from "./media";
import { searchKinds } from "./search";
import type { KindRegistry } from "../renderer/types";

/** type → Kind；分组文件由不同 owner 维护，这里只汇总。 */
export const registry: KindRegistry = {
  ...layoutKinds,
  ...cardKinds,
  ...basicKinds,
  ...formKinds,
  ...searchKinds,
  ...mediaKinds,
};
