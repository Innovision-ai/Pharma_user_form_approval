"""Role management: which role (and which user) may open which module / screen / action.

The catalog is a fixed tree (module > screen > action). Only leaf keys are stored in
role_permissions; a module or screen is granted when any leaf under it is granted, so
`has_permission(..., "gxp_it.preventive_maintenance")` means "can open the screen".

Each user starts from their role's grants; user_permission_overrides adds or removes
single permissions for that one user (two IT Support users can differ).

ADMIN (IT Executor) always holds every permission: it owns this screen, and keeping it
fixed means nobody can lock the whole system out of role management.
"""
from typing import Optional

from sqlalchemy.orm import Session

from app.constants import (
    MODULE_FOLDER_REQUESTS, MODULE_GXP_IT, MODULE_LABELS, MODULE_MASTER, MODULE_REPORTS,
    MODULE_USER_REQUESTS, MODULES, ROLE_ADMIN, ROLE_EMPLOYEE, ROLE_HOD, ROLE_INVENTORY_REQUESTOR,
    ROLE_IT, ROLE_QA, USER_ROLES,
)
from app.models import RolePermission, User, UserPermissionOverride

# Leaf keys used by the routers and the frontend
PERM_CREATE_REQUEST = "user_requests.create_request"
PERM_DEACTIVATE_ALL = "user_requests.deactivate_all"
PERM_FOLDER_REQUEST = "folder_requests.folder_request"
PERM_EQUIPMENT_MASTER = "master.equipment_master"
PERM_ASSET_MANAGEMENT = "master.asset_management"
PERM_PM = "gxp_it.preventive_maintenance"
PERM_PM_VIEW = "gxp_it.preventive_maintenance.view"
PERM_PM_EDIT = "gxp_it.preventive_maintenance.edit"
PERM_PR = "gxp_it.periodic_review"
PERM_PR_VIEW = "gxp_it.periodic_review.view"
PERM_PR_EDIT = "gxp_it.periodic_review.edit"
PERM_BACKUP = "gxp_it.backup_schedule"
PERM_BACKUP_CREATE = "gxp_it.backup_schedule.create"
PERM_BACKUP_VIEW = "gxp_it.backup_schedule.view"
PERM_PASSWORD_VAULT = "gxp_it.password_vault"
PERM_INVENTORY_REPORT = "reports.inventory"
PERM_USER_STATUS_REPORT = "reports.user_status"

# `requires`: granting this action also grants that one (you cannot edit what you cannot see).
CATALOG = [
    {"key": MODULE_USER_REQUESTS, "label": MODULE_LABELS[MODULE_USER_REQUESTS], "children": [
        {"key": PERM_CREATE_REQUEST, "label": "Create Request"},
        {"key": PERM_DEACTIVATE_ALL, "label": "Deactivate All My Access"},
    ]},
    {"key": MODULE_FOLDER_REQUESTS, "label": MODULE_LABELS[MODULE_FOLDER_REQUESTS], "children": [
        {"key": PERM_FOLDER_REQUEST, "label": "Folder / Project Request"},
    ]},
    {"key": MODULE_MASTER, "label": MODULE_LABELS[MODULE_MASTER], "children": [
        {"key": PERM_EQUIPMENT_MASTER, "label": "Equipment Master"},
        {"key": PERM_ASSET_MANAGEMENT, "label": "Asset Management"},
    ]},
    {"key": MODULE_GXP_IT, "label": MODULE_LABELS[MODULE_GXP_IT], "children": [
        {"key": PERM_PM, "label": "Preventive Maintenance", "children": [
            {"key": PERM_PM_VIEW, "label": "View access"},
            {"key": PERM_PM_EDIT, "label": "Edit access", "requires": PERM_PM_VIEW},
        ]},
        {"key": PERM_PR, "label": "Periodic Review", "children": [
            {"key": PERM_PR_VIEW, "label": "View access"},
            {"key": PERM_PR_EDIT, "label": "Edit access", "requires": PERM_PR_VIEW},
        ]},
        {"key": PERM_BACKUP, "label": "Backup Schedule", "children": [
            {"key": PERM_BACKUP_CREATE, "label": "Create schedule", "requires": PERM_BACKUP_VIEW},
            {"key": PERM_BACKUP_VIEW, "label": "View schedule"},
        ]},
        {"key": PERM_PASSWORD_VAULT, "label": "Password Vault"},
    ]},
    {"key": MODULE_REPORTS, "label": MODULE_LABELS[MODULE_REPORTS], "children": [
        {"key": PERM_INVENTORY_REPORT, "label": "Inventory Report"},
        {"key": PERM_USER_STATUS_REPORT, "label": "Active & Inactive Report"},
    ]},
]


def _leaves(nodes: list[dict]) -> list[dict]:
    out = []
    for n in nodes:
        out.extend(_leaves(n["children"]) if n.get("children") else [n])
    return out


LEAVES = _leaves(CATALOG)
ALL_PERMISSIONS = [n["key"] for n in LEAVES]
PERMISSION_LABELS = {n["key"]: n["label"] for n in LEAVES}
REQUIRES = {n["key"]: n["requires"] for n in LEAVES if n.get("requires")}


def full_label(key: str) -> str:
    """'GxP IT Operations > Preventive Maintenance > Edit access' for audit rows."""
    def walk(nodes, trail):
        for n in nodes:
            path = trail + [n["label"]]
            if n["key"] == key:
                return path
            if n.get("children"):
                hit = walk(n["children"], path)
                if hit:
                    return hit
        return None
    return " > ".join(walk(CATALOG, []) or [key])


_USER_SIDE = [PERM_CREATE_REQUEST, PERM_FOLDER_REQUEST, PERM_ASSET_MANAGEMENT]
_GXP_ALL = [PERM_PM_VIEW, PERM_PM_EDIT, PERM_PR_VIEW, PERM_PR_EDIT,
            PERM_BACKUP_CREATE, PERM_BACKUP_VIEW, PERM_PASSWORD_VAULT]

# Same access each role had before role management existed.
DEFAULT_GRANTS = {
    ROLE_EMPLOYEE: _USER_SIDE + [PERM_DEACTIVATE_ALL],
    ROLE_HOD: list(_USER_SIDE),
    ROLE_QA: list(_USER_SIDE),
    ROLE_ADMIN: list(ALL_PERMISSIONS),
    ROLE_IT: _USER_SIDE + _GXP_ALL,
    ROLE_INVENTORY_REQUESTOR: [PERM_ASSET_MANAGEMENT],
}


def ensure_defaults(db: Session) -> None:
    """Load the default grants the first time (empty table)."""
    if db.query(RolePermission.id).first():
        return
    for role, keys in DEFAULT_GRANTS.items():
        db.add_all(RolePermission(role=role, permission=k) for k in keys)
    db.commit()


def with_requirements(keys) -> set[str]:
    out = {k for k in keys if k in PERMISSION_LABELS}
    out |= {REQUIRES[k] for k in out if k in REQUIRES}
    return out


def without_orphans(keys: set[str]) -> set[str]:
    """Drop actions whose required access is missing (no Edit without View)."""
    return {k for k in keys if k not in REQUIRES or REQUIRES[k] in keys}


def role_permissions(db: Session, role: str) -> set[str]:
    if role == ROLE_ADMIN:
        return set(ALL_PERMISSIONS)
    rows = db.query(RolePermission.permission).filter(RolePermission.role == role).all()
    return {r[0] for r in rows if r[0] in PERMISSION_LABELS}


def user_overrides(db: Session, employee_id: str) -> tuple[set[str], set[str]]:
    """(added, removed) relative to the user's role."""
    rows = db.query(UserPermissionOverride).filter(UserPermissionOverride.employee_id == employee_id).all()
    added = {r.permission for r in rows if r.granted and r.permission in PERMISSION_LABELS}
    removed = {r.permission for r in rows if not r.granted and r.permission in PERMISSION_LABELS}
    return added, removed


def user_permissions(db: Session, user: User) -> set[str]:
    """Effective access: role grants + this user's additions - this user's removals."""
    if user.role == ROLE_ADMIN:
        return set(ALL_PERMISSIONS)
    added, removed = user_overrides(db, user.employee_id)
    return without_orphans(with_requirements((role_permissions(db, user.role) | added) - removed))


def set_user_permissions(db: Session, user: User, keys: set[str]) -> None:
    """Store `keys` as the user's access, as the difference from their role."""
    role = role_permissions(db, user.role)
    db.query(UserPermissionOverride).filter(UserPermissionOverride.employee_id == user.employee_id).delete()
    db.add_all(UserPermissionOverride(employee_id=user.employee_id, permission=k, granted=True)
               for k in sorted(keys - role))
    db.add_all(UserPermissionOverride(employee_id=user.employee_id, permission=k, granted=False)
               for k in sorted(role - keys))


def all_grants(db: Session) -> dict[str, list[str]]:
    return {role: sorted(role_permissions(db, role)) for role in USER_ROLES}


def set_role_permissions(db: Session, role: str, keys: set[str]) -> None:
    db.query(RolePermission).filter(RolePermission.role == role).delete()
    db.add_all(RolePermission(role=role, permission=k) for k in sorted(keys))


def granted(perms: set[str], key: str) -> bool:
    """`key` may be a leaf, a screen or a module: true when any leaf under it is held."""
    return any(p == key or p.startswith(key + ".") for p in perms)


def has_permission(db: Session, user: Optional[User], key: str) -> bool:
    return bool(user) and granted(user_permissions(db, user), key)


def allowed_modules(db: Session, user: User) -> list[str]:
    perms = user_permissions(db, user)
    return [m for m in MODULES if granted(perms, m)]
