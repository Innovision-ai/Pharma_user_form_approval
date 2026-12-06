import { useEffect, useMemo, useState } from "react";
import {
  BarChart3, Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ClipboardCheck, Database,
  FolderKey, Lock, Minus, RotateCcw, Save, Search, ServerCog, ShieldCheck, Users, type LucideIcon,
} from "lucide-react";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import type { PermissionGrid, PermissionNode, RoleColumn } from "../types";
import { Card } from "../components/ui/Card";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Modal } from "../components/ui/Modal";
import { Field, FieldLabel, Input, Textarea } from "../components/ui/Input";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useAuth } from "../context/AuthContext";

const MODULE_ICONS: Record<string, LucideIcon> = {
  user_requests: ClipboardCheck, folder_requests: FolderKey, master: Database, gxp_it: ServerCog, reports: BarChart3,
};

type Grants = Record<string, Set<string>>;
type CellState = "on" | "partial" | "off";

interface Row { node: PermissionNode; depth: number; path: string[]; leaves: string[] }

const leavesOf = (n: PermissionNode): string[] => (n.children?.length ? n.children.flatMap(leavesOf) : [n.key]);

function flatten(nodes: PermissionNode[], depth = 0, path: string[] = []): Row[] {
  return nodes.flatMap((node) => [
    { node, depth, path: [...path, node.label], leaves: leavesOf(node) },
    ...flatten(node.children ?? [], depth + 1, [...path, node.label]),
  ]);
}

const toSets = (g: Record<string, string[]>): Grants => Object.fromEntries(Object.entries(g).map(([r, k]) => [r, new Set(k)]));

/** Tri-state permission cell: a checkbox for an action, a "select all" for a module / screen. */
function PermissionCell({ state, changed, locked, onClick, label }: {
  state: CellState; changed: boolean; locked: boolean; onClick: () => void; label: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "on" ? true : state === "partial" ? "mixed" : false}
      aria-label={label}
      title={locked ? "IT Executor always has full access" : label}
      disabled={locked}
      onClick={onClick}
      className={cn(
        "relative mx-auto flex h-6 w-6 items-center justify-center rounded-md border-2 transition-all duration-150",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2",
        state === "on" && "border-brand-600 bg-brand-600 text-white shadow-sm shadow-brand-600/30",
        state === "partial" && "border-brand-500 bg-brand-50 text-brand-600",
        state === "off" && "border-slate-300 bg-white text-transparent hover:border-brand-400",
        locked ? "cursor-not-allowed opacity-45" : "hover:scale-110",
        changed && "ring-2 ring-amber-400 ring-offset-2",
      )}
    >
      {state === "on" && <Check size={14} strokeWidth={3} />}
      {state === "partial" && <Minus size={14} strokeWidth={3} />}
    </button>
  );
}

export function RoleManagementPage() {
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
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const load = (g: PermissionGrid) => {
    setGrid(g);
    setSaved(toSets(g.grants));
    setDraft(toSets(g.grants));
  };

  useEffect(() => {
    api.getPermissionGrid().then(load).catch((e) => setError(e instanceof Error ? e.message : "Could not load role permissions"));
  }, []);

  const rows = useMemo(() => (grid ? flatten(grid.catalog) : []), [grid]);
  const totalLeaves = useMemo(() => rows.filter((r) => !r.node.children?.length).length, [rows]);
  const requires = useMemo(() => Object.fromEntries(rows.filter((r) => r.node.requires).map((r) => [r.node.key, r.node.requires!])), [rows]);
  const labelOf = useMemo(() => Object.fromEntries(rows.map((r) => [r.node.key, r.path.join(" › ")])), [rows]);

  // While searching every match is shown with its parents, whatever is collapsed.
  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const under = (r: Row, parent: string) => r.node.key.startsWith(parent + ".");
    if (q) {
      // A row matches through its own label, a parent's or a child's
      return rows.filter((r) => r.path.some((p) => p.toLowerCase().includes(q))
        || rows.some((o) => under(o, r.node.key) && o.node.label.toLowerCase().includes(q)));
    }
    return rows.filter((r) => ![...collapsed].some((c) => under(r, c)));
  }, [rows, query, collapsed]);

  const changes = useMemo(() => {
    if (!grid) return [];
    return grid.roles.filter((r) => !r.locked).map((role) => {
      const before = saved[role.code] ?? new Set<string>();
      const after = draft[role.code] ?? new Set<string>();
      return {
        role,
        added: [...after].filter((k) => !before.has(k)),
        removed: [...before].filter((k) => !after.has(k)),
      };
    }).filter((c) => c.added.length || c.removed.length);
  }, [grid, saved, draft]);
  const changeCount = changes.reduce((n, c) => n + c.added.length + c.removed.length, 0);

  const cellState = (role: string, leaves: string[]): CellState => {
    const have = leaves.filter((k) => draft[role]?.has(k)).length;
    return have === 0 ? "off" : have === leaves.length ? "on" : "partial";
  };
  const cellChanged = (role: string, leaves: string[]) => leaves.some((k) => (draft[role]?.has(k) ?? false) !== (saved[role]?.has(k) ?? false));

  const toggle = (role: RoleColumn, leaves: string[]) => {
    if (role.locked) return;
    const turnOff = cellState(role.code, leaves) === "on";
    setDraft((prev) => {
      const next = new Set(prev[role.code]);
      if (turnOff) {
        leaves.forEach((k) => next.delete(k));
        // An action cannot stay without the access it depends on (no Edit without View)
        Object.entries(requires).forEach(([k, req]) => { if (!next.has(req)) next.delete(k); });
      } else {
        leaves.forEach((k) => { next.add(k); if (requires[k]) next.add(requires[k]); });
      }
      return { ...prev, [role.code]: next };
    });
  };

  const discard = () => setDraft(Object.fromEntries(Object.entries(saved).map(([r, s]) => [r, new Set(s)])));

  const save = async () => {
    if (!reason.trim() || !password) return;
    setSaving(true);
    try {
      const grants = Object.fromEntries(Object.entries(draft).map(([r, s]) => [r, [...s]]));
      const res = await api.savePermissionGrid(grants, { auth_password: password, auth_reason: reason.trim() });
      load(res);
      setReviewOpen(false);
      setReason("");
      setPassword("");
      showToast(`Role permissions saved (${res.changed} change${res.changed === 1 ? "" : "s"} recorded in the audit trail)`);
      await refreshUser();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Could not save role permissions", "error");
    } finally {
      setSaving(false);
    }
  };

  const modulesFor = (role: string) => grid?.catalog.filter((m) => leavesOf(m).some((k) => draft[role]?.has(k))) ?? [];

  if (error) return <div className="p-10 text-center text-sm text-red-600">{error}</div>;
  if (!grid) return <div className="p-10 text-center text-sm text-slate-400">Loading role permissions…</div>;

  const allExpanded = collapsed.size === 0;

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        eyebrow="GxP IT Operations"
        title="Role Management"
        description="Choose which modules, screens and actions each role can use. Changes apply to every user with that role at their next page load, and are e-signed and written to the audit trail."
      />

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
              className={cn(
                "surface p-4 text-left transition-all hover:-translate-y-0.5",
                active && "ring-2 ring-brand-500",
              )}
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
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="relative w-full sm:max-w-xs">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search module, screen or action" className="pl-9" data-testid="role-search" />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-semibold text-slate-500">
            <span className="flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded bg-brand-600 text-white"><Check size={10} strokeWidth={3} /></span>Granted</span>
            <span className="flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded border-2 border-brand-500 bg-brand-50 text-brand-600"><Minus size={10} strokeWidth={3} /></span>Partly granted</span>
            <span className="flex items-center gap-1.5"><span className="h-4 w-4 rounded ring-2 ring-amber-400" />Unsaved change</span>
            <Button
              variant="ghost" size="sm"
              onClick={() => setCollapsed(allExpanded ? new Set(rows.filter((r) => r.node.children?.length).map((r) => r.node.key)) : new Set())}
            >
              {allExpanded ? <><ChevronsDownUp size={14} /> Collapse all</> : <><ChevronsUpDown size={14} /> Expand all</>}
            </Button>
          </div>
        </div>

        {/* Permission grid */}
        <div className="max-h-[calc(100vh-22rem)] min-h-[20rem] overflow-auto">
          <table className="w-full min-w-[860px] border-separate border-spacing-0 text-sm" data-testid="permission-grid">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-30 border-b border-slate-200 bg-white px-6 py-3 text-left text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
                  Module / Screen / Action
                </th>
                {grid.roles.map((role) => (
                  <th
                    key={role.code}
                    className={cn(
                      "sticky top-0 z-20 w-[118px] border-b border-slate-200 bg-white px-2 py-3 text-center align-bottom transition-colors",
                      focusRole === role.code && "bg-brand-50",
                    )}
                  >
                    <p className="text-xs font-bold text-slate-700">{role.label}</p>
                    {role.locked
                      ? <Badge className="mt-1 !px-2 !py-0.5 !text-[10px]"><Lock size={9} /> Full access</Badge>
                      : <p className="mt-1 text-[10px] font-medium text-slate-400">{role.code}</p>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ node, depth, path, leaves }) => {
                const isModule = depth === 0;
                const hasChildren = !!node.children?.length;
                const isOpen = !collapsed.has(node.key) || !!query.trim();
                const Icon = MODULE_ICONS[node.key];
                return (
                    <tr key={node.key} className={cn("group", isModule ? "bg-slate-50/80" : "hover:bg-brand-50/30")}>
                      <td className={cn(
                        "sticky left-0 z-10 border-b border-slate-100 py-2.5 pr-4",
                        isModule ? "bg-slate-50" : "bg-white group-hover:bg-[#f8f9ff]",
                      )} style={{ paddingLeft: `${24 + depth * 26}px` }}>
                        <div className="flex items-center gap-2">
                          {hasChildren ? (
                            <button
                              type="button"
                              aria-label={isOpen ? `Collapse ${node.label}` : `Expand ${node.label}`}
                              aria-expanded={isOpen}
                              onClick={() => setCollapsed((prev) => {
                                const next = new Set(prev);
                                if (next.has(node.key)) next.delete(node.key); else next.add(node.key);
                                return next;
                              })}
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                            >
                              {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </button>
                          ) : <span className={cn("ml-1.5 mr-1 h-1.5 w-1.5 rounded-full", depth > 1 ? "bg-slate-300" : "bg-brand-300")} />}
                          {Icon && <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-brand-600 shadow-sm ring-1 ring-slate-200"><Icon size={15} /></span>}
                          <span className={cn(
                            isModule ? "font-bold text-slate-800" : depth === 1 ? "font-semibold text-slate-700" : "text-[13px] text-slate-500",
                          )}>{node.label}</span>
                          {node.requires && <span className="text-[10px] font-medium text-slate-400">(includes {labelOf[node.requires]?.split(" › ").pop()?.toLowerCase()})</span>}
                        </div>
                      </td>
                      {grid.roles.map((role) => {
                        const state = role.locked ? "on" : cellState(role.code, leaves);
                        return (
                          <td key={role.code} className={cn("border-b border-slate-100 px-2 py-2.5 text-center transition-colors", focusRole === role.code && "bg-brand-50/60")}>
                            <PermissionCell
                              state={state}
                              locked={role.locked}
                              changed={!role.locked && cellChanged(role.code, leaves)}
                              onClick={() => toggle(role, leaves)}
                              label={`${role.label}: ${path.join(" › ")}`}
                            />
                          </td>
                        );
                      })}
                    </tr>
                );
              })}
              {visibleRows.length === 0 && (
                <tr><td colSpan={grid.roles.length + 1} className="px-6 py-12 text-center text-sm text-slate-400">No module, screen or action matches “{query}”.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="text-xs text-slate-400">
        User Management and Role Management stay with the IT Executor role. Workflow steps (who reviews or approves a request) still follow each user&apos;s role.
      </p>

      {/* Unsaved changes bar */}
      {changeCount > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4" data-testid="unsaved-bar">
          <div className="flex w-full max-w-xl items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-2xl backdrop-blur">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-sm font-extrabold text-amber-700">{changeCount}</span>
            <p className="min-w-0 flex-1 text-sm font-semibold text-slate-700">Unsaved change{changeCount === 1 ? "" : "s"} across {changes.length} role{changes.length === 1 ? "" : "s"}</p>
            <Button variant="ghost" size="sm" onClick={discard}><RotateCcw size={14} /> Discard</Button>
            <Button size="sm" onClick={() => setReviewOpen(true)} data-testid="review-save-btn"><Save size={14} /> Review &amp; save</Button>
          </div>
        </div>
      )}

      <Modal
        open={reviewOpen}
        title="Review permission changes"
        size="lg"
        onClose={() => !saving && setReviewOpen(false)}
        footer={<>
          <Button variant="secondary" onClick={() => setReviewOpen(false)} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving || !reason.trim() || !password} data-testid="confirm-save-btn">
            {saving ? "Saving…" : "Sign & save"}
          </Button>
        </>}
      >
        <div className="space-y-4">
          {changes.map(({ role, added, removed }) => (
            <div key={role.code} className="rounded-xl border border-slate-200">
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                <p className="text-sm font-bold text-slate-800">{role.label}</p>
                <p className="text-[11px] font-semibold text-slate-400">{role.users} active user{role.users === 1 ? "" : "s"} affected</p>
              </div>
              <ul className="divide-y divide-slate-100 text-sm">
                {added.map((k) => (
                  <li key={k} className="flex items-center gap-2 px-4 py-2"><Badge tone="green">Grant</Badge><span className="text-slate-600">{labelOf[k]}</span></li>
                ))}
                {removed.map((k) => (
                  <li key={k} className="flex items-center gap-2 px-4 py-2"><Badge tone="red">Revoke</Badge><span className="text-slate-600">{labelOf[k]}</span></li>
                ))}
              </ul>
            </div>
          ))}
          <div className="rounded-xl bg-brand-50/60 p-4">
            <p className="mb-3 text-xs font-semibold text-brand-800">Electronic signature: confirm with your password and give a reason. Both are stored in the audit trail.</p>
            <div className="space-y-3">
              <Field>
                <FieldLabel>Reason for change</FieldLabel>
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Access review AR-2026-14: IT Support limited to view only" className="min-h-[72px]" data-testid="esign-reason" />
              </Field>
              <Field>
                <FieldLabel>Your password</FieldLabel>
                <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" data-testid="esign-password" />
              </Field>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
