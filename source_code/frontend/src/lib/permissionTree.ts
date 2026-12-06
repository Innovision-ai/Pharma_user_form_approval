import type { PermissionNode } from "../types";

/** One line of the module > screen > action tree, with the leaf keys under it. */
export interface PermissionRow { node: PermissionNode; depth: number; path: string[]; leaves: string[] }
export type CellState = "on" | "partial" | "off";

export const leavesOf = (n: PermissionNode): string[] => (n.children?.length ? n.children.flatMap(leavesOf) : [n.key]);

export function flattenCatalog(nodes: PermissionNode[], depth = 0, path: string[] = []): PermissionRow[] {
  return nodes.flatMap((node) => [
    { node, depth, path: [...path, node.label], leaves: leavesOf(node) },
    ...flattenCatalog(node.children ?? [], depth + 1, [...path, node.label]),
  ]);
}

export function cellState(granted: Set<string> | undefined, leaves: string[]): CellState {
  const have = leaves.filter((k) => granted?.has(k)).length;
  return have === 0 ? "off" : have === leaves.length ? "on" : "partial";
}

/** Tick / untick every leaf of a cell. Turning on an action adds the access it needs
 *  (Edit adds View); turning off that access drops the actions depending on it. */
export function toggleLeaves(current: Set<string>, leaves: string[], requires: Record<string, string>): Set<string> {
  const next = new Set(current);
  if (cellState(current, leaves) === "on") {
    leaves.forEach((k) => next.delete(k));
    Object.entries(requires).forEach(([k, req]) => { if (!next.has(req)) next.delete(k); });
  } else {
    leaves.forEach((k) => { next.add(k); if (requires[k]) next.add(requires[k]); });
  }
  return next;
}

/** Rows to show: search matches (with parents and children), else everything not collapsed. */
export function visibleRows(rows: PermissionRow[], query: string, collapsed: Set<string>): PermissionRow[] {
  const q = query.trim().toLowerCase();
  const under = (r: PermissionRow, parent: string) => r.node.key.startsWith(parent + ".");
  if (q) {
    return rows.filter((r) => r.path.some((p) => p.toLowerCase().includes(q))
      || rows.some((o) => under(o, r.node.key) && o.node.label.toLowerCase().includes(q)));
  }
  return rows.filter((r) => ![...collapsed].some((c) => under(r, c)));
}
