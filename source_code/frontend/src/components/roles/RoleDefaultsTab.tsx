import { useEffect, useMemo, useState } from "react";
import { ChevronsDownUp, ChevronsUpDown, Lock, Search, ShieldCheck, Users } from "lucide-react";
import { api, type ESign } from "../../lib/api";
import { cn } from "../../lib/cn";
import { cellState, flattenCatalog, leavesOf, toggleLeaves, visibleRows } from "../../lib/permissionTree";
import type { PermissionGrid, RoleColumn } from "../../types";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { useToast } from "../ui/Toast";
import { useAuth } from "../../context/AuthContext";
import { ChangeReviewModal, GridLegend, PermissionCell, TreeLabel, UnsavedBar } from "./PermissionParts";

type Grants = Record<string, Set<string>>;
const toSets = (g: Record<string, string[]>): Grants => Object.fromEntries(Object.entries(g).map(([r, k]) => [r, new Set(k)]));

/** Roles x module / screen / action: the access every user of a role starts with. */
export function RoleDefaultsTab() {
  const { showToast } = useToast();
  const { refreshUser } = useAuth();
  const [grid, setGrid] = useState<PermissionGrid | null>(null);
  const [saved, setSaved] = useState<Grants>({});
  const [draft, setDraft] = useState<Grants>({});
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [focusRole, setFocusRole] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);

  const load = (g: PermissionGrid) => {
    setGrid(g);
    setSaved(toSets(g.grants));
    setDraft(toSets(g.grants));
  };

  useEffect(() => {
    api.getPermissionGrid().then(load).catch((e) => setError(e instanceof Error ? e.message : "Could not load role permissions"));
  }, []);

  const rows = useMemo(() => (grid ? flattenCatalog(grid.catalog) : []), [grid]);
  const totalLeaves = useMemo(() => rows.filter((r) => !r.node.children?.length).length, [rows]);
  const requires = useMemo(() => Object.fromEntries(rows.filter((r) => r.node.requires).map((r) => [r.node.key, r.node.requires!])), [rows]);
  const labelOf = useMemo(() => Object.fromEntries(rows.map((r) => [r.node.key, r.path.join(" › ")])), [rows]);
  const shown = useMemo(() => visibleRows(rows, query, collapsed), [rows, query, collapsed]);

  const changes = useMemo(() => {
    if (!grid) return [];
    return grid.roles.filter((r) => !r.locked).map((role) => {
      const before = saved[role.code] ?? new Set<string>();
      const after = draft[role.code] ?? new Set<string>();
      return {
        key: role.code,
        title: role.label,
        subtitle: `${role.users} active user${role.users === 1 ? "" : "s"} affected (unless set individually)`,
        added: [...after].filter((k) => !before.has(k)),
        removed: [...before].filter((k) => !after.has(k)),
      };
    }).filter((c) => c.added.length || c.removed.length);
  }, [grid, saved, draft]);
  const changeCount = changes.reduce((n, c) => n + c.added.length + c.removed.length, 0);

  const cellChanged = (role: string, leaves: string[]) => leaves.some((k) => (draft[role]?.has(k) ?? false) !== (saved[role]?.has(k) ?? false));
  const toggle = (role: RoleColumn, leaves: string[]) => {
    if (role.locked) return;
    setDraft((prev) => ({ ...prev, [role.code]: toggleLeaves(prev[role.code] ?? new Set(), leaves, requires) }));
  };
  const discard = () => setDraft(Object.fromEntries(Object.entries(saved).map(([r, s]) => [r, new Set(s)])));

  const save = async (esign: ESign) => {
    try {
      const grants = Object.fromEntries(Object.entries(draft).map(([r, s]) => [r, [...s]]));
      const res = await api.savePermissionGrid(grants, esign);
      load(res);
      setReviewOpen(false);
      showToast(`Role permissions saved (${res.changed} change${res.changed === 1 ? "" : "s"} recorded in the audit trail)`);
      await refreshUser();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Could not save role permissions", "error");
      throw e;
    }
  };

  const modulesFor = (role: string) => grid?.catalog.filter((m) => leavesOf(m).some((k) => draft[role]?.has(k))) ?? [];

  if (error) return <div className="p-10 text-center text-sm text-red-600">{error}</div>;
  if (!grid) return <div className="p-10 text-center text-sm text-slate-400">Loading role permissions…</div>;

  const allExpanded = collapsed.size === 0;

  return (
    <div className="space-y-6">
      {/* Role overview */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {grid.roles.map((role) => {
          const count = role.locked ? totalLeaves : draft[role.code]?.size ?? 0;
          const mods = role.locked ? grid.catalog : modulesFor(role.code);
          const active = focusRole === role.code;
          return (
            <button
              key={role.code}
              type="button"
              onClick={() => setFocusRole(active ? null : role.code)}
              aria-pressed={active}
              data-testid={`role-card-${role.code}`}
              className={cn("surface p-4 text-left transition-all hover:-translate-y-0.5", active && "ring-2 ring-brand-500")}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-bold leading-tight text-slate-800">{role.label}</p>
                {role.locked ? <Lock size={14} className="shrink-0 text-slate-400" /> : <ShieldCheck size={14} className="shrink-0 text-brand-500" />}
              </div>
              <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-slate-400"><Users size={11} /> {role.users} active user{role.users === 1 ? "" : "s"}</p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-indigo-500 transition-all" style={{ width: `${(count / totalLeaves) * 100}%` }} />
              </div>
              <p className="mt-1.5 text-[11px] font-semibold text-slate-500">{count} / {totalLeaves} permissions · {mods.length} module{mods.length === 1 ? "" : "s"}</p>
            </button>
          );
        })}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="relative w-full sm:max-w-xs">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search module, screen or action" className="pl-9" data-testid="role-search" />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-semibold text-slate-500">
            <GridLegend />
            <Button
              variant="ghost" size="sm"
              onClick={() => setCollapsed(allExpanded ? new Set(rows.filter((r) => r.node.children?.length).map((r) => r.node.key)) : new Set())}
            >
              {allExpanded ? <><ChevronsDownUp size={14} /> Collapse all</> : <><ChevronsUpDown size={14} /> Expand all</>}
            </Button>
          </div>
        </div>

        <div className="max-h-[calc(100vh-22rem)] min-h-[20rem] overflow-auto">
          <table className="w-full min-w-[860px] border-separate border-spacing-0 text-sm" data-testid="permission-grid">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-30 border-b border-slate-200 bg-white px-6 py-3 text-left text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
                  Module / Screen / Action
                </th>
                {grid.roles.map((role) => (
                  <th key={role.code} className={cn("sticky top-0 z-20 w-[118px] border-b border-slate-200 bg-white px-2 py-3 text-center align-bottom transition-colors", focusRole === role.code && "bg-brand-50")}>
                    <p className="text-xs font-bold text-slate-700">{role.label}</p>
                    {role.locked
                      ? <Badge className="mt-1 !px-2 !py-0.5 !text-[10px]"><Lock size={9} /> Full access</Badge>
                      : <p className="mt-1 text-[10px] font-medium text-slate-400">{role.code}</p>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(({ node, depth, path, leaves }) => {
                const isModule = depth === 0;
                return (
                  <tr key={node.key} className={cn("group", isModule ? "bg-slate-50/80" : "hover:bg-brand-50/30")}>
                    <td className={cn("sticky left-0 z-10 border-b border-slate-100 py-2.5 pr-4", isModule ? "bg-slate-50" : "bg-white group-hover:bg-[#f8f9ff]")} style={{ paddingLeft: `${24 + depth * 26}px` }}>
                      <TreeLabel
                        node={node} depth={depth}
                        open={!collapsed.has(node.key) || !!query.trim()}
                        onToggle={() => setCollapsed((prev) => { const next = new Set(prev); if (next.has(node.key)) next.delete(node.key); else next.add(node.key); return next; })}
                        requiresLabel={node.requires ? labelOf[node.requires]?.split(" › ").pop() : undefined}
                      />
                    </td>
                    {grid.roles.map((role) => (
                      <td key={role.code} className={cn("border-b border-slate-100 px-2 py-2.5 text-center transition-colors", focusRole === role.code && "bg-brand-50/60")}>
                        <PermissionCell
                          state={role.locked ? "on" : cellState(draft[role.code], leaves)}
                          locked={role.locked}
                          changed={!role.locked && cellChanged(role.code, leaves)}
                          onClick={() => toggle(role, leaves)}
                          label={`${role.label}: ${path.join(" › ")}`}
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
              {shown.length === 0 && (
                <tr><td colSpan={grid.roles.length + 1} className="px-6 py-12 text-center text-sm text-slate-400">No module, screen or action matches “{query}”.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="text-xs text-slate-400">
        Every user starts with their role&apos;s access; use the User access tab to add or remove items for one person. User Management and Role Management stay with the IT Executor role.
      </p>

      <UnsavedBar
        count={changeCount}
        summary={`Unsaved change${changeCount === 1 ? "" : "s"} across ${changes.length} role${changes.length === 1 ? "" : "s"}`}
        onDiscard={discard}
        onReview={() => setReviewOpen(true)}
      />
      <ChangeReviewModal open={reviewOpen} groups={changes} labelOf={labelOf} onClose={() => setReviewOpen(false)} onSave={save} />
    </div>
  );
}
