import {
  Bell,
  Calendar,
  ClipboardCheck,
  ClipboardList,
  Database,
  FileClock,
  FlaskConical,
  FolderKey,
  HardDrive,
  Key,
  LayoutDashboard,
  ShieldCheck,
  UserMinus,
  UserRoundCheck,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { ModuleCode, Role } from "../types";
import { PERM } from "./permissions";

/** `perm`: Role Management permission needed to see the entry; `roles`: fixed role check (admin-only pages) */
export interface NavItem { to: string; label: string; icon: LucideIcon; roles?: Role[]; perm?: string }
export type Can = (permission: string) => boolean;

export interface ModuleDef {
  code: ModuleCode;
  label: string;
  short: string;
  /** Menu shown in the sidebar while this module is active (UI requirements, section 1) */
  nav: NavItem[];
}

const DASHBOARD: NavItem = { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard };
const AUDIT: NavItem = { to: "/audit", label: "Audit Trail", icon: FileClock };
const NOTIFICATIONS: NavItem = { to: "/notifications", label: "Notifications", icon: Bell };

export const MODULE_DEFS: ModuleDef[] = [
  {
    code: "user_requests", label: "User Request Management", short: "User Requests",
    nav: [
      DASHBOARD,
      { to: "/uam/requests", label: "Create Request", icon: ClipboardCheck, perm: PERM.createRequest },
      { to: "/uam/deactivate-all", label: "Deactivate All My Access", icon: UserMinus, perm: PERM.deactivateAll },
      AUDIT, NOTIFICATIONS,
    ],
  },
  {
    code: "folder_requests", label: "Folder Request Management", short: "Folder Requests",
    nav: [
      DASHBOARD,
      { to: "/folder-requests", label: "Raise Folder / Project Request", icon: FolderKey, perm: PERM.folderRequest },
      AUDIT, NOTIFICATIONS,
    ],
  },
  {
    code: "master", label: "Master Management", short: "Master",
    nav: [
      DASHBOARD,
      { to: "/equipment", label: "Equipment Master", icon: FlaskConical, perm: PERM.equipmentMaster },
      { to: "/asset-requests", label: "Asset Request", icon: Database, perm: PERM.assetManagement },
      AUDIT, NOTIFICATIONS,
    ],
  },
  {
    code: "gxp_it", label: "GxP IT Operations", short: "GxP IT Ops",
    nav: [
      { to: "/users", label: "Qualizone User Management", icon: Users, roles: ["ADMIN"] },
      { to: "/roles", label: "Role Management", icon: ShieldCheck, roles: ["ADMIN"] },
      { to: "/preventive-maintenance", label: "Preventive Maintenance", icon: Wrench, perm: PERM.pm },
      { to: "/periodic-review", label: "Periodic Review", icon: Calendar, perm: PERM.periodicReview },
      { to: "/backup-schedule", label: "Backup", icon: HardDrive, perm: PERM.backup },
      { to: "/vault", label: "Password Vault", icon: Key, perm: PERM.passwordVault },
      AUDIT, NOTIFICATIONS,
    ],
  },
  {
    code: "reports", label: "Reports", short: "Reports",
    nav: [
      DASHBOARD,
      { to: "/inventory", label: "Inventory Report", icon: ClipboardList, perm: PERM.inventoryReport },
      { to: "/reports/user-status", label: "Active / Inactive User Report", icon: UserRoundCheck, perm: PERM.userStatusReport },
      AUDIT, NOTIFICATIONS,
    ],
  },
];

export const moduleDef = (code: ModuleCode) => MODULE_DEFS.find((m) => m.code === code)!;

export function navFor(code: ModuleCode, role: Role, can: Can): NavItem[] {
  return moduleDef(code).nav.filter((n) => (!n.roles || n.roles.includes(role)) && (!n.perm || can(n.perm)));
}

/** Landing page when a module is opened: its first menu entry the role can use. */
export function moduleHome(code: ModuleCode, role: Role, can: Can): string {
  return navFor(code, role, can)[0]?.to ?? "/dashboard";
}

/** Shared pages (dashboard, audit, notifications, about) are open in every module. */
const ROUTE_MODULES: Array<[string, ModuleCode[]]> = [
  ["/uam/deactivate-all", ["user_requests"]],
  ["/uam/requests", ["user_requests", "folder_requests"]],
  ["/uam/bulk", ["user_requests"]],
  ["/folder-requests", ["folder_requests"]],
  ["/equipment", ["master", "reports"]],
  ["/asset-requests", ["master"]],
  ["/users", ["gxp_it"]],
  ["/roles", ["gxp_it"]],
  ["/preventive-maintenance", ["gxp_it"]],
  ["/periodic-review", ["gxp_it"]],
  ["/backup-schedule", ["gxp_it"]],
  ["/vault", ["gxp_it"]],
  ["/inventory", ["reports"]],
  ["/reports", ["reports"]],
];

/** Modules that give access to a path, or null when the page is shared. */
export function modulesForPath(path: string): ModuleCode[] | null {
  const hit = ROUTE_MODULES.find(([prefix]) => path === prefix || path.startsWith(prefix + "/"));
  return hit ? hit[1] : null;
}

/** Module a path belongs to, preferring the one already active. */
export function moduleForPath(path: string, active: ModuleCode | null, selected: ModuleCode[]): ModuleCode | null {
  const mods = modulesForPath(path);
  if (!mods) return active;
  if (active && mods.includes(active)) return active;
  return mods.find((m) => selected.includes(m)) ?? null;
}
