import { useEffect, useMemo, useState } from "react";
import { ChevronsDownUp, ChevronsUpDown, Lock, RotateCcw, Search, UserCog } from "lucide-react";
import { api, type ESign } from "../../lib/api";
import { cn } from "../../lib/cn";
import { cellState, flattenCatalog, toggleLeaves, visibleRows } from "../../lib/permissionTree";
import type { PermissionGrid, UserAccessRow, UserPermissionView } from "../../types";
import { Card } from "../ui/Card";
import { Avatar } from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input, Select } from "../ui/Input";
import { useToast } from "../ui/Toast";
import { useAuth } from "../../context/AuthContext";
import { ChangeReviewModal, GridLegend, PermissionCell, TreeLabel, UnsavedBar } from "./PermissionParts";

/** Where a leaf's access comes from, shown next to its checkbox. */
function SourceChip({ inRole, has }: { inRole: boolean; has: boolean }) {
  if (has && inRole) return <span className="text-[11px] font-semibold text-slate-400">From role</span>;
  if (has) return <Badge tone="green" className="!py-0.5">Added for user</Badge>;
  if (inRole) return <Badge tone="red" className="!py-0.5">Removed for user</Badge>;
  return <span className="text-[11px] text-slate-300">—</span>;
}

/** One user's access: their role's default plus items added or removed for them only. */
export function UserAccessTab({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string) => void }) {
  const { showToast } = useToast();
  const { currentUser, refreshUser } = useAuth();
  const [grid, setGrid] = useState<PermissionGrid | null>(null);
  const [users, setUsers] = useState<UserAccessRow[]>([]);
  const [view, setView] = useState<UserPermissionView | null>(null);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);

  const loadUsers = () => api.listUserPermissions().then(setUsers);

  useEffect(() => {
    Promise.all([api.getPermissionGrid(), api.listUserPermissions()])
      .then(([g, u]) => { setGrid(g); setUsers(u); })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load users"));
  }, []);

  // Open the first user when none is chosen (or the chosen one is unknown)
  useEffect(() => {
    if (users.length && (!selectedId || !users.some((u) => u.employee_id === selectedId))) onSelect(users[0].employee_id);
  }, [users, selectedId, onSelect]);

  useEffect(() => {
    if (!selectedId) return;
    setView(null);
    api.getUserPermissions(selectedId)
      .then((v) => { setView(v); setDraft(new Set(v.permissions)); })
      .catch((e) => showToast(e instanceof Error ? e.message : "Could not load this user's access", "error"));
  }, [selectedId, showToast]);

  const rows = useMemo(() => (grid ? flattenCatalog(grid.catalog) : []), [grid]);
  const requires = useMemo(() => Object.fromEntries(rows.filter((r) => r.node.requires).map((r) => [r.node.key, r.node.requires!])), [rows]);
  const labelOf = useMemo(() => Object.fromEntries(rows.map((r) => [r.node.key, r.path.join(" › ")])), [rows]);
  const shown = useMemo(() => visibleRows(rows, query, collapsed), [rows, query, collapsed]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => (!roleFilter || u.role === roleFilter)
      && (!q || `${u.name} ${u.employee_id} ${u.department}`.toLowerCase().includes(q)));
  }, [users, search, roleFilter]);

  const saved = useMemo(() => new Set(view?.permissions ?? []), [view]);
  const roleSet = useMemo(() => new Set(view?.role_permissions ?? []), [view]);
  const added = [...draft].filter((k) => !saved.has(k));
  const removed = [...saved].filter((k) => !draft.has(k));
  const dirty = added.length + removed.length;
  const diffFromRole = [...draft].filter((k) => !roleSet.has(k)).length + [...roleSet].filter((k) => !draft.has(k)).length;

  const choose = (id: string) => {
    if (id === selectedId) return;
    if (dirty && !window.confirm("Discard the unsaved changes for this user?")) return;
    onSelect(id);
  };

  const save = async (esign: ESign) => {
    if (!view) return;
    try {
      const res = await api.saveUserPermissions(view.employee_id, [...draft], esign);
      setView(res);
      setDraft(new Set(res.permissions));
      setReviewOpen(false);
      showToast(`Access saved for ${res.name} (${res.changed} change${res.changed === 1 ? "" : "s"} recorded in the audit trail)`);
      await loadUsers();
      if (res.employee_id === currentUser?.employee_id) await refreshUser();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Could not save this user's access", "error");
      throw e;
    }
  };

  if (error) return <div className="p-10 text-center text-sm text-red-600">{error}</div>;
  if (!grid) return <div className="p-10 text-center text-sm text-slate-400">Loading users…</div>;

  const allExpanded = collapsed.size === 0;
  const locked = !!view?.locked;

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      {/* User list */}
      <Card className="flex max-h-[calc(100vh-14rem)] min-h-[24rem] flex-col overflow-hidden">
        <div className="space-y-2 border-b border-slate-100 p-4">
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, user ID, department" className="pl-9" data-testid="user-search" />
          </div>
          <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Filter by role" data-testid="user-role-filter">
            <option value="">All roles</option>
            {grid.roles.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
          </Select>
        </div>
        <ul className="flex-1 overflow-y-auto p-2" aria-label="Users">
          {filteredUsers.map((u) => (
            <li key={u.employee_id}>
              <button
                type="button"
                onClick={() => choose(u.employee_id)}
                aria-current={u.employee_id === selectedId}
                data-testid={`user-row-${u.employee_id}`}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition",
                  u.employee_id === selectedId ? "bg-brand-50 ring-1 ring-brand-200" : "hover:bg-slate-50",
                  !u.active && "opacity-50",
                )}
              >
                <Avatar name={u.name} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-800">{u.name}</span>
                  <span className="block truncate text-[11px] text-slate-400">{u.employee_id} · {u.role_label}{u.active ? "" : " · Inactive"}</span>
                </span>
                {u.changes > 0 && (
                  <span title={`${u.changes} item${u.changes === 1 ? "" : "s"} set differently from the role`} className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-700">
                    {u.changes}
                  </span>
                )}
              </button>
            </li>
          ))}
          {filteredUsers.length === 0 && <li className="px-3 py-8 text-center text-sm text-slate-400">No users match.</li>}
        </ul>
      </Card>

      {/* Selected user's access */}
      <Card className="overflow-hidden">
        {!view ? (
          <div className="p-10 text-center text-sm text-slate-400">Loading access…</div>
        ) : (
          <>
            <div className="flex flex-col gap-4 border-b border-slate-100 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={view.name} size="lg" />
                <div className="min-w-0">
                  <p className="truncate text-lg font-bold text-slate-900" data-testid="selected-user-name">{view.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <Badge tone="blue">{view.role_label}</Badge>
                    <span>{view.employee_id} · {view.department} · Plant {view.plant}</span>
                  </div>
                </div>
              </div>
              {locked ? (
                <Badge><Lock size={11} /> Full access (IT Executor)</Badge>
              ) : (
                <div className="flex items-center gap-3">
                  <span className={cn("text-xs font-semibold", diffFromRole ? "text-amber-700" : "text-slate-400")} data-testid="diff-from-role">
                    {diffFromRole ? `${diffFromRole} item${diffFromRole === 1 ? "" : "s"} differ from the role` : "Same as role default"}
                  </span>
                  <Button variant="secondary" size="sm" disabled={!diffFromRole} onClick={() => setDraft(new Set(roleSet))} data-testid="reset-to-role">
                    <RotateCcw size={13} /> Reset to role
                  </Button>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="relative w-full sm:max-w-xs">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search module, screen or action" className="pl-9" />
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

            <div className="max-h-[calc(100vh-24rem)] min-h-[18rem] overflow-auto">
              <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm" data-testid="user-permission-grid">
                <thead>
                  <tr className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
                    <th className="sticky top-0 z-20 border-b border-slate-200 bg-white px-6 py-3 text-left">Module / Screen / Action</th>
                    <th className="sticky top-0 z-20 w-40 border-b border-slate-200 bg-white px-3 py-3 text-left">Source</th>
                    <th className="sticky top-0 z-20 w-24 border-b border-slate-200 bg-white px-3 py-3 text-center">Access</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(({ node, depth, path, leaves }) => {
                    const isLeaf = !node.children?.length;
                    const changed = leaves.some((k) => draft.has(k) !== saved.has(k));
                    return (
                      <tr key={node.key} className={cn(depth === 0 ? "bg-slate-50/80" : "hover:bg-brand-50/30")}>
                        <td className="border-b border-slate-100 py-2.5 pr-4" style={{ paddingLeft: `${24 + depth * 26}px` }}>
                          <TreeLabel
                            node={node} depth={depth}
                            open={!collapsed.has(node.key) || !!query.trim()}
                            onToggle={() => setCollapsed((prev) => { const next = new Set(prev); if (next.has(node.key)) next.delete(node.key); else next.add(node.key); return next; })}
                            requiresLabel={node.requires ? labelOf[node.requires]?.split(" › ").pop() : undefined}
                          />
                        </td>
                        <td className="border-b border-slate-100 px-3 py-2.5">
                          {isLeaf && !locked && <SourceChip inRole={roleSet.has(node.key)} has={draft.has(node.key)} />}
                        </td>
                        <td className="border-b border-slate-100 px-3 py-2.5 text-center">
                          <PermissionCell
                            state={locked ? "on" : cellState(draft, leaves)}
                            locked={locked}
                            changed={!locked && changed}
                            onClick={() => setDraft((prev) => toggleLeaves(prev, leaves, requires))}
                            label={`${view.name}: ${path.join(" › ")}`}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!locked && (
              <p className="flex items-center gap-2 border-t border-slate-100 px-6 py-3 text-xs text-slate-400">
                <UserCog size={14} /> Changes apply to {view.name} only. Items left as “From role” follow future changes to the {view.role_label} role.
              </p>
            )}
          </>
        )}
      </Card>

      <UnsavedBar
        count={dirty}
        summary={view ? `Unsaved change${dirty === 1 ? "" : "s"} for ${view.name}` : ""}
        onDiscard={() => setDraft(new Set(saved))}
        onReview={() => setReviewOpen(true)}
      />
      {view && (
        <ChangeReviewModal
          open={reviewOpen}
          groups={[{ key: view.employee_id, title: `${view.name} (${view.employee_id})`, subtitle: view.role_label, added, removed }]}
          labelOf={labelOf}
          onClose={() => setReviewOpen(false)}
          onSave={save}
        />
      )}
    </div>
  );
}
