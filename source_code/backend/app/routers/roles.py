"""Role Management: the permission grid (roles x module / screen / action) and each
user's own access on top of their role."""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import permissions
from app.audit import log_audit
from app.constants import MODULE_GXP_IT, ROLE_ADMIN, ROLE_LABELS, USER_ROLES
from app.database import get_db
from app.deps import require_module, require_role, verify_current_password
from app.models import User, UserPermissionOverride

router = APIRouter(prefix="/api/roles", tags=["roles"], dependencies=[Depends(require_module(MODULE_GXP_IT))])


def _grid(db: Session) -> dict:
    counts = {r: 0 for r in USER_ROLES}
    for (role,) in db.query(User.role).filter(User.active.is_(True)).all():
        if role in counts:
            counts[role] += 1
    return {
        "catalog": permissions.CATALOG,
        "roles": [{"code": r, "label": ROLE_LABELS[r], "locked": r == ROLE_ADMIN, "users": counts[r]}
                  for r in USER_ROLES],
        "grants": permissions.all_grants(db),
    }


@router.get("/permissions")
def get_permission_grid(db: Session = Depends(get_db), _: User = Depends(require_role(ROLE_ADMIN))):
    return _grid(db)


class PermissionGridIn(BaseModel):
    grants: dict[str, list[str]]
    auth_password: str
    auth_reason: str


@router.put("/permissions")
def save_permission_grid(
    payload: PermissionGridIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(ROLE_ADMIN)),
):
    """Save the grid in one go (e-signed). Only roles whose grants changed are written;
    each added / removed permission is one audit row."""
    verify_current_password(current_user, payload.auth_password)
    reason = payload.auth_reason.strip()
    if not reason:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A reason is required to change role permissions")

    unknown_roles = [r for r in payload.grants if r not in USER_ROLES]
    if unknown_roles:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown role: {', '.join(unknown_roles)}")
    unknown = sorted({k for keys in payload.grants.values() for k in keys} - set(permissions.ALL_PERMISSIONS))
    if unknown:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown permission: {', '.join(unknown)}")

    changed = 0
    for role, keys in payload.grants.items():
        if role == ROLE_ADMIN:
            continue  # always full access
        old = permissions.role_permissions(db, role)
        new = permissions.with_requirements(keys)
        if old == new:
            continue
        permissions.set_role_permissions(db, role, new)
        # A user's own addition / removal that now matches the role is no longer a difference
        ids = [u.employee_id for u in db.query(User.employee_id).filter(User.role == role)]
        for o in db.query(UserPermissionOverride).filter(UserPermissionOverride.employee_id.in_(ids)):
            if o.granted == (o.permission in new):
                db.delete(o)
        label = ROLE_LABELS[role]
        for key in sorted(new - old):
            log_audit(db, current_user, "ROLE_PERMISSION_GRANTED",
                      f"{label}: access granted to {permissions.full_label(key)}. Reason: {reason}",
                      entity=f"Role {label}", field=permissions.full_label(key),
                      old="No access", new="Granted", commit=False)
            changed += 1
        for key in sorted(old - new):
            log_audit(db, current_user, "ROLE_PERMISSION_REVOKED",
                      f"{label}: access revoked from {permissions.full_label(key)}. Reason: {reason}",
                      entity=f"Role {label}", field=permissions.full_label(key),
                      old="Granted", new="No access", commit=False)
            changed += 1
    db.commit()
    return {**_grid(db), "changed": changed}


# ---------- Per-user access ----------

def _user_view(db: Session, user: User) -> dict:
    added, removed = permissions.user_overrides(db, user.employee_id)
    locked = user.role == ROLE_ADMIN
    return {
        "employee_id": user.employee_id, "name": user.name, "role": user.role,
        "role_label": ROLE_LABELS.get(user.role, user.role), "department": user.department,
        "plant": user.plant, "active": user.active, "locked": locked,
        "role_permissions": sorted(permissions.role_permissions(db, user.role)),
        "added": [] if locked else sorted(added), "removed": [] if locked else sorted(removed),
        "permissions": sorted(permissions.user_permissions(db, user)),
    }


def _get_user(db: Session, employee_id: str) -> User:
    user = db.query(User).filter(User.employee_id == employee_id).first()
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"User {employee_id} not found")
    return user


@router.get("/users")
def list_user_access(db: Session = Depends(get_db), _: User = Depends(require_role(ROLE_ADMIN))):
    """Every user with how many permissions differ from their role (left-hand list)."""
    diffs: dict[str, int] = {}
    for (emp,) in db.query(UserPermissionOverride.employee_id).all():
        diffs[emp] = diffs.get(emp, 0) + 1
    users = db.query(User).order_by(User.active.desc(), User.name).all()
    return [{"employee_id": u.employee_id, "name": u.name, "role": u.role,
             "role_label": ROLE_LABELS.get(u.role, u.role), "department": u.department,
             "active": u.active, "changes": 0 if u.role == ROLE_ADMIN else diffs.get(u.employee_id, 0)}
            for u in users]


@router.get("/users/{employee_id}")
def get_user_access(employee_id: str, db: Session = Depends(get_db), _: User = Depends(require_role(ROLE_ADMIN))):
    return _user_view(db, _get_user(db, employee_id))


class UserAccessIn(BaseModel):
    permissions: list[str]
    auth_password: str
    auth_reason: str


@router.put("/users/{employee_id}")
def save_user_access(
    employee_id: str,
    payload: UserAccessIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(ROLE_ADMIN)),
):
    """Set one user's access (e-signed). Stored as the difference from their role, so
    later role changes still reach them; sending the role's own list resets the user."""
    verify_current_password(current_user, payload.auth_password)
    reason = payload.auth_reason.strip()
    if not reason:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A reason is required to change user access")
    user = _get_user(db, employee_id)
    if user.role == ROLE_ADMIN:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "IT Executor users always have full access")
    unknown = sorted(set(payload.permissions) - set(permissions.ALL_PERMISSIONS))
    if unknown:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown permission: {', '.join(unknown)}")

    old = permissions.user_permissions(db, user)
    new = permissions.with_requirements(payload.permissions)
    permissions.set_user_permissions(db, user, new)
    who = f"{user.name} ({user.employee_id})"
    for key in sorted(new - old):
        log_audit(db, current_user, "USER_PERMISSION_GRANTED",
                  f"{who}: access granted to {permissions.full_label(key)}. Reason: {reason}",
                  entity=f"User {user.employee_id}", field=permissions.full_label(key),
                  old="No access", new="Granted", commit=False)
    for key in sorted(old - new):
        log_audit(db, current_user, "USER_PERMISSION_REVOKED",
                  f"{who}: access revoked from {permissions.full_label(key)}. Reason: {reason}",
                  entity=f"User {user.employee_id}", field=permissions.full_label(key),
                  old="Granted", new="No access", commit=False)
    db.commit()
    return {**_user_view(db, user), "changed": len(new ^ old)}
