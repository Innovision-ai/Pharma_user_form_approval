import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { ShieldCheck, UserCog } from "lucide-react";
import { cn } from "../lib/cn";
import { PageHeader } from "../components/ui/PageHeader";
import { RoleDefaultsTab } from "../components/roles/RoleDefaultsTab";
import { UserAccessTab } from "../components/roles/UserAccessTab";

const TABS = [
  { id: "roles", label: "Role defaults", icon: ShieldCheck },
  { id: "users", label: "User access", icon: UserCog },
] as const;

/** Role defaults (what each role starts with) and User access (per-person changes).
 *  ?tab=users&user=<id> opens one user's access directly (link from User Management). */
export function RoleManagementPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "users" ? "users" : "roles";
  const userId = params.get("user");

  const selectUser = useCallback((id: string) => setParams({ tab: "users", user: id }, { replace: true }), [setParams]);

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        eyebrow="GxP IT Operations"
        title="Role Management"
        description="Each role has a default set of modules, screens and actions. Individual users start with their role's access, and you can add or remove items for one person. Every change is e-signed and written to the audit trail."
      />

      <div role="tablist" aria-label="Role Management" className="inline-flex rounded-xl border border-slate-200 bg-white/70 p-1 shadow-sm">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-testid={`tab-${id}`}
            onClick={() => setParams(id === "users" && userId ? { tab: id, user: userId } : { tab: id })}
            className={cn(
              "flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition",
              tab === id ? "bg-brand-600 text-white shadow" : "text-slate-500 hover:text-slate-800",
            )}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {tab === "roles" ? <RoleDefaultsTab /> : <UserAccessTab selectedId={userId} onSelect={selectUser} />}
    </div>
  );
}
