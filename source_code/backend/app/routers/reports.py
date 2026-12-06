"""Reports module: Active / Inactive user list per equipment."""
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.access import user_access
from app.constants import MODULE_REPORTS
from app.database import get_db
from app.deps import get_current_plant, get_current_user, require_module, require_permission
from app.permissions import PERM_USER_STATUS_REPORT
from app.models import Equipment, User

router = APIRouter(prefix="/api/reports", tags=["reports"],
                   dependencies=[Depends(require_module(MODULE_REPORTS))])


@router.get("/equipment-users", dependencies=[Depends(require_permission(PERM_USER_STATUS_REPORT))])
def equipment_user_report(
    equipment_code: Optional[str] = None,
    status_filter: str = Query(default="all", alias="status", pattern="^(active|inactive|all)$"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    token_plant: Optional[str] = Depends(get_current_plant),
):
    """One section per equipment: equipment details as the header, then
    Sr. No., user full name, user ID on the system, role and Active / Inactive."""
    q = db.query(Equipment)
    plant = token_plant or current_user.plant
    if plant:
        q = q.filter(Equipment.plant == plant)
    if equipment_code:
        q = q.filter(Equipment.equipment_code == equipment_code)
    equipment = q.order_by(Equipment.equipment_code).all()

    by_code: dict[str, list[dict]] = {}
    for a in user_access(db, asset_code=equipment_code):
        by_code.setdefault(a["equipment_code"], []).append(a)

    sections = []
    for e in equipment:
        rows = by_code.get(e.equipment_code, [])
        if status_filter != "all":
            want = "Active" if status_filter == "active" else "Inactive"
            rows = [a for a in rows if a["status"] == want]
        rows.sort(key=lambda a: ((a["user_name"] or "").lower(), a["employee_id"]))
        sections.append({
            "equipment": {
                "equipment_code": e.equipment_code, "name": e.name, "plant": e.plant,
                "location": e.location, "system_type": e.system_type, "system_id": e.system_id,
                "computer_system_id": e.computer_system_id, "application_name": e.application_name,
                "make": e.make, "model_name": e.model_name, "hostname": e.hostname,
                "ip_address": e.ip_address, "active": e.active,
            },
            "users": [
                {"sr_no": i, "full_name": a["user_name"], "employee_id": a["employee_id"],
                 "user_id": a["user_id"], "role": a["role"], "status": a["status"]}
                for i, a in enumerate(rows, start=1)
            ],
            "active_count": sum(1 for a in rows if a["status"] == "Active"),
            "inactive_count": sum(1 for a in rows if a["status"] != "Active"),
        })
    return {"plant": plant, "status": status_filter, "sections": sections}
