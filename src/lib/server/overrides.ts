import { all } from "./db";
import { simulations } from "../content";

/** Content items switched off by an administrator (questions and simulations). */
export async function disabledIds(): Promise<Set<string>> {
  return new Set((await all<{ item_id: string }>("SELECT item_id FROM content_overrides WHERE disabled = 1")).map((r) => r.item_id));
}

/** Simulations that are currently enabled. Disabled ones vanish from the pathway and from certification requirements. */
export async function activeSimulations() {
  const [sims, off] = await Promise.all([simulations(), disabledIds()]);
  return sims.filter((s) => !off.has(s.id));
}
