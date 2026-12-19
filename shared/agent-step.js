import { sidebarParts } from "./sidebar.js";
import { KEY } from "./store.js";

// Query the chosen sidebar, not its visibility. Home can arrive before the sidebar's view catches up.
const rows = (root, read) => {
  const inbox = sidebarParts(root).stack?.active === "inbox";
  return read(inbox ? KEY.inboxRows : KEY.agentsRows) ?? {};
};
export function agentStep(root, read, spaces, by) {
  const { order = [], view = null } = rows(root, read);
  const home = read(KEY.home);
  if (view === null || spaces.some(s => s.active && s.machine === null && s.id === home)) {
    return (by > 0 ? order[0] : order.at(-1)) ?? null;
  }
  const at = order.indexOf(view);
  return at < 0 ? null : order[at + by] ?? null;
}
// The nth row (1-based) of the chosen sidebar's order, as the number keys pick it.
export function agentAt(root, read, index) {
  const { order = [] } = rows(root, read);
  return Number.isInteger(index) && index > 0 ? order[index - 1] ?? null : null;
}
