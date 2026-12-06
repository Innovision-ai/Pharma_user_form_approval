"""Role Management: the permission grid (roles x module / screen / action)."""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import permissions
from app.audit import log_audit
from app.constants import MODULE_GXP_IT, ROLE_ADMIN, ROLE_LABELS, USER_ROLES
from app.database import get_db
from app.deps import require_module, require_role, verify_current_password
from app.models import User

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
