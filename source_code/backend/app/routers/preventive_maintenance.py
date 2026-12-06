"""Preventive Maintenance router.

Additions:
  - Show Computer System ID (already in _build_row)
  - Exclude retired (active=False) equipment
  - auth_password required for update-done (e-signature)
  - Audit trail per update
  - PM History table: PMHistory written on each update-done (new table pm_history via models/schema_compat)
  - /history/{equipment_code} endpoint to view PM history for a system
  - Additional systems not in Equipment: AdditionalPMSystem new table with endpoints
  - /planner endpoint (monthly / yearly)
  - plant scoping
"""
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import Boolean, Column, Integer, String, Date, DateTime, Text
from sqlalchemy.orm import Session
from datetime import datetime

from app.constants import MODULE_GXP_IT
from app.deps import require_module, require_permission
from app.permissions import PERM_PM, PERM_PM_EDIT
from app.database import get_db, Base
from app.deps import get_current_user, get_current_plant, verify_current_password
from app.models import Equipment, PreventiveMaintenanceEntry, User
from app.audit import diff_and_log, log_audit
from app.scheduling import next_due, overdue_details, require_not_future

router = APIRouter(prefix="/api/preventive-maintenance", tags=["preventive-maintenance"], dependencies=[Depends(require_module(MODULE_GXP_IT))])


# ---------------------------------------------------------------------------
# Additional local models registered on Base (new tables auto-created by create_all)
# ---------------------------------------------------------------------------

class PMHistory(Base):
    __tablename__ = "pm_history"
    id = Column(Integer, primary_key=True)
    equipment_code = Column(String(20), index=True)
    pm_date = Column(Date)
    frequency_months = Column(Integer)
    notes = Column(Text, nullable=True)
    performed_by = Column(String(120))
    performed_at = Column(DateTime, default=datetime.utcnow)
    # Completion after the due date: Breakdown / QMS details and deviation number
    due_date = Column(Date, nullable=True)
    overdue = Column(Boolean, default=False)
    breakdown_details = Column(Text, nullable=True)
    deviation_no = Column(String(80), nullable=True)
    attachment_id = Column(Integer, nullable=True)


class AdditionalPMSystem(Base):
    __tablename__ = "additional_pm_systems"
    id = Column(Integer, primary_key=True)
    system_name = Column(String(160))
    system_id = Column(String(60), nullable=True)
    computer_system_id = Column(String(60), nullable=True)
    frequency_months = Column(Integer, default=6)
    plant = Column(String(20), default="P1")
    last_pm_date = Column(Date, nullable=True)
    next_pm_date = Column(Date, nullable=True)
    notes = Column(Text, nullable=True)
    updated_by = Column(String(120), default="")
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    created_by = Column(String(120), default="")
    created_at = Column(DateTime, default=datetime.utcnow)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _active_pm_equipment(
    db: Session,
    plant: Optional[str] = None,
    include_retired: bool = False,
):
    """Equipment with a computer_system_id (PM eligible). Retired systems are
    listed for their history only and never appear in the planner."""
    q = db.query(Equipment).filter(Equipment.computer_system_id.isnot(None))
    if not include_retired:
        q = q.filter(Equipment.active.is_(True))
    if plant:
        q = q.filter(Equipment.plant == plant)
    return q.order_by(Equipment.equipment_code).all()


def _get_or_create_entry(db: Session, equipment_code: str, freq: int = 6) -> PreventiveMaintenanceEntry:
    entry = db.query(PreventiveMaintenanceEntry).filter(
        PreventiveMaintenanceEntry.equipment_code == equipment_code
    ).first()
    if not entry:
        entry = PreventiveMaintenanceEntry(
            equipment_code=equipment_code,
            frequency_months=freq,
            updated_by="",
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
    return entry


def _build_row(eq: Equipment, entry: Optional[PreventiveMaintenanceEntry]) -> dict:
    return {
        "equipment_code": eq.equipment_code,
        "equipment_name": eq.name,
        "system_type": eq.system_type,
        "computer_system_id": eq.computer_system_id,
        "department": eq.location,
        "plant": eq.plant,
        "make": eq.make,
        "last_pm_date": entry.last_pm_date.isoformat() if entry and entry.last_pm_date else None,
        "next_pm_date": entry.next_pm_date.isoformat() if entry and entry.next_pm_date else None,
        "frequency_months": entry.frequency_months if entry else 6,
        "notes": entry.notes if entry else None,
        "updated_by": entry.updated_by if entry else None,
        "updated_at": entry.updated_at.isoformat() if entry and entry.updated_at else None,
        "source": "equipment",
        "active": eq.active,
    }


def _build_additional_row(sys: AdditionalPMSystem) -> dict:
    return {
        "equipment_code": f"ADD-{sys.id}",
        "equipment_name": sys.system_name,
        "system_type": None,
        "computer_system_id": sys.computer_system_id,
        "system_id": sys.system_id,
        "department": None,
        "plant": sys.plant,
        "make": None,
        "last_pm_date": sys.last_pm_date.isoformat() if sys.last_pm_date else None,
        "next_pm_date": sys.next_pm_date.isoformat() if sys.next_pm_date else None,
        "frequency_months": sys.frequency_months,
        "notes": sys.notes,
        "updated_by": sys.updated_by,
        "updated_at": sys.updated_at.isoformat() if sys.updated_at else None,
        "source": "additional",
        "additional_id": sys.id,
        "active": True,
    }


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.get("", dependencies=[Depends(require_permission(PERM_PM))])
def list_pm(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    plant: Optional[str] = Depends(get_current_plant),
):
    equips = _active_pm_equipment(db, plant=plant, include_retired=True)
    rows = []
    for eq in equips:
        entry = db.query(PreventiveMaintenanceEntry).filter(
            PreventiveMaintenanceEntry.equipment_code == eq.equipment_code
        ).first()
        rows.append(_build_row(eq, entry))

    # Include additional PM systems
    add_q = db.query(AdditionalPMSystem)
    if plant:
        add_q = add_q.filter(AdditionalPMSystem.plant == plant)
    for sys in add_q.all():
        rows.append(_build_additional_row(sys))

    return rows


@router.get("/planner", dependencies=[Depends(require_permission(PERM_PM))])
def get_planner(
    year: int,
    month: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    plant: Optional[str] = Depends(get_current_plant),
):
    """Return PM planner for a given year (and optionally month)."""
    all_rows = list_pm(db=db, current_user=current_user, plant=plant)
    result = []
    for row in all_rows:
        if not row["active"]:
            continue  # retired systems are kept for history, not planned
        next_date_str = row.get("next_pm_date")
        if not next_date_str:
            result.append(row)
            continue
        next_date = date.fromisoformat(next_date_str)
        if next_date.year == year and (month is None or next_date.month == month):
            result.append(row)
    return result


@router.get("/history/{equipment_code}", dependencies=[Depends(require_permission(PERM_PM))])
def get_pm_history(
    equipment_code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return all PM history entries for a given equipment code."""
    records = (
        db.query(PMHistory)
        .filter(PMHistory.equipment_code == equipment_code)
        .order_by(PMHistory.pm_date.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "equipment_code": r.equipment_code,
            "pm_date": r.pm_date.isoformat() if r.pm_date else None,
            "frequency_months": r.frequency_months,
            "notes": r.notes,
            "performed_by": r.performed_by,
            "performed_at": r.performed_at.isoformat() if r.performed_at else None,
            "due_date": r.due_date.isoformat() if r.due_date else None,
            "overdue": bool(r.overdue),
            "breakdown_details": r.breakdown_details,
            "deviation_no": r.deviation_no,
            "attachment_id": r.attachment_id,
        }
        for r in records
    ]


@router.put("/{equipment_code}/update-done", dependencies=[Depends(require_permission(PERM_PM_EDIT))])
def update_done(
    equipment_code: str,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if equipment_code.startswith("ADD-") and equipment_code[4:].isdigit():
        # Additional (non-equipment) system listed in the PM table
        return update_additional_system(int(equipment_code[4:]), payload, db, current_user)

    # E-signature
    verify_current_password(current_user, payload.get("auth_password"))

    eq = db.query(Equipment).filter(Equipment.equipment_code == equipment_code).first()
    if not eq:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Equipment not found")
    if not eq.active:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Equipment is retired")

    freq = int(payload.get("frequency_months", 6))
    entry = _get_or_create_entry(db, equipment_code, freq)

    old_last = entry.last_pm_date
    last_date = date.fromisoformat(payload["last_pm_date"])
    require_not_future(last_date, "PM done date")
    due = entry.next_pm_date
    overdue = overdue_details(db, payload, due)
    next_date = next_due(last_date, freq)

    entry.last_pm_date = last_date
    entry.next_pm_date = next_date
    entry.frequency_months = freq
    entry.notes = payload.get("notes")
    entry.updated_by = current_user.name
    db.commit()
    db.refresh(entry)

    # Write PM history row
    history = PMHistory(
        equipment_code=equipment_code,
        pm_date=last_date,
        frequency_months=freq,
        notes=payload.get("notes"),
        performed_by=current_user.name,
        due_date=due,
        **overdue,
    )
    db.add(history)
    db.commit()

    # Audit
    reason = payload.get("reason", "")
    late = (f" — completed after due date {due:%d/%m/%Y}; deviation {overdue['deviation_no']}"
            if overdue["overdue"] else "")
    log_audit(
        db, current_user, "PM_UPDATED",
        f"PM performed for {eq.name} ({equipment_code})" + (f" — {reason}" if reason else "") + late,
        entity=equipment_code, field="Last PM Date",
        old=old_last,
        new=last_date,
        plant=eq.plant,
    )

    return _build_row(eq, entry)


# ---------------------------------------------------------------------------
# Additional PM Systems CRUD
# ---------------------------------------------------------------------------

@router.get("/additional", dependencies=[Depends(require_permission(PERM_PM))])
def list_additional_systems(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    plant: Optional[str] = Depends(get_current_plant),
):
    q = db.query(AdditionalPMSystem)
    if plant:
        q = q.filter(AdditionalPMSystem.plant == plant)
    return [_build_additional_row(s) for s in q.all()]


@router.post("/additional", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_permission(PERM_PM_EDIT))])
def add_additional_system(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    token_plant: Optional[str] = Depends(get_current_plant),
):
    if not str(payload.get("system_name") or "").strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "System name is required")
    sys = AdditionalPMSystem(
        system_name=payload["system_name"].strip(),
        system_id=payload.get("system_id"),
        computer_system_id=payload.get("computer_system_id"),
        frequency_months=int(payload.get("frequency_months") or 6),
        plant=token_plant or payload.get("plant") or current_user.plant,
        created_by=current_user.name,
        updated_by=current_user.name,
    )
    db.add(sys)
    db.commit()
    db.refresh(sys)
    log_audit(
        db, current_user, "PM_ADDITIONAL_CREATED",
        f"Additional PM system added: {sys.system_name}",
        entity=f"ADD-{sys.id}", field="Status", old=None, new="Active",
        plant=sys.plant,
    )
    return _build_additional_row(sys)


@router.put("/additional/{system_id}", dependencies=[Depends(require_permission(PERM_PM_EDIT))])
def update_additional_system(
    system_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # E-signature
    verify_current_password(current_user, payload.get("auth_password"))

    sys = db.query(AdditionalPMSystem).filter(AdditionalPMSystem.id == system_id).first()
    if not sys:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Additional PM system not found")

    old_snap = {
        "system_name": sys.system_name, "system_id": sys.system_id,
        "computer_system_id": sys.computer_system_id, "frequency_months": sys.frequency_months,
        "last_pm_date": sys.last_pm_date,
    }
    sys.system_name = payload.get("system_name") or sys.system_name
    sys.system_id = payload.get("system_id", sys.system_id)
    sys.computer_system_id = payload.get("computer_system_id", sys.computer_system_id)
    sys.frequency_months = int(payload.get("frequency_months") or sys.frequency_months)
    sys.updated_by = current_user.name

    if "last_pm_date" in payload:
        last_date = date.fromisoformat(payload["last_pm_date"])
        require_not_future(last_date, "PM done date")
        due = sys.next_pm_date
        overdue = overdue_details(db, payload, due)
        sys.last_pm_date = last_date
        sys.next_pm_date = next_due(last_date, sys.frequency_months)
        # Write history
        history = PMHistory(
            equipment_code=f"ADD-{sys.id}",
            pm_date=last_date,
            frequency_months=sys.frequency_months,
            notes=payload.get("notes"),
            performed_by=current_user.name,
            due_date=due,
            **overdue,
        )
        db.add(history)

    if payload.get("notes") is not None:
        sys.notes = payload["notes"]

    db.commit()
    db.refresh(sys)

    new_snap = {
        "system_name": sys.system_name, "system_id": sys.system_id,
        "computer_system_id": sys.computer_system_id, "frequency_months": sys.frequency_months,
        "last_pm_date": sys.last_pm_date,
    }
    changes = diff_and_log(
        db, current_user, "PM_ADDITIONAL_UPDATED", f"ADD-{sys.id}", old_snap, new_snap,
        labels={"system_name": "System Name", "system_id": "System ID",
                "computer_system_id": "Computer System ID", "frequency_months": "Frequency (months)",
                "last_pm_date": "Last PM Date"},
        plant=sys.plant,
    )
    if not changes:
        log_audit(db, current_user, "PM_ADDITIONAL_UPDATED",
                  f"Additional PM system updated: {sys.system_name}", entity=f"ADD-{sys.id}", plant=sys.plant)
    return _build_additional_row(sys)


@router.delete("/additional/{system_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_permission(PERM_PM_EDIT))])
def delete_additional_system(
    system_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sys = db.query(AdditionalPMSystem).filter(AdditionalPMSystem.id == system_id).first()
    if not sys:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Additional PM system not found")
    name = sys.system_name
    plant = sys.plant
    db.delete(sys)
    db.commit()
    log_audit(
        db, current_user, "PM_ADDITIONAL_DELETED",
        f"Additional PM system deleted: {name}",
        entity=f"ADD-{system_id}", field="Status", old="Active", new="Deleted",
        plant=plant,
    )
