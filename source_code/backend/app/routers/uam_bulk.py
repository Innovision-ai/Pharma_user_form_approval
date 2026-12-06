"""Bulk UAM requests.

A bulk groups several equipment requests raised together. The header
(`UAMBulkRequest`, code e.g. 26-000007) carries ONE reviewer / department
approver / QA approver. While it is being approved, reviewer and QA see one item
and one decision (approve / reject / send back) applies to every line.

Each line is a normal `UAMRequest` row with code "<bulk code>.<n>" and its own IT
executor. Lines mirror the bulk's status during approval; once QA approves, the
bulk becomes IN_EXECUTION and every line moves to PENDING_EXECUTION, from where
they are executed, rejected and acknowledged one by one (uam_requests router).
"""
import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.constants import (
    ROLE_ADMIN, ROLE_EMPLOYEE, ROLE_HOD, ROLE_IT, ROLE_QA,
    UAM_STATUS_CANCELLED, UAM_STATUS_CORRECTION, UAM_STATUS_IN_EXECUTION,
    UAM_STATUS_PENDING_DEPARTMENT, UAM_STATUS_PENDING_EXECUTION, UAM_STATUS_PENDING_QA,
    UAM_STATUS_PENDING_REVIEW, UAM_STATUS_REJECTED,
    MODULE_LABELS, MODULE_USER_REQUESTS,
)
from app.database import get_db
from app.deps import get_current_plant, get_current_user, get_session_modules, module_selected, require_permission
from app.permissions import PERM_CREATE_REQUEST
from app.models import AuditLog, Notification, UAMBulkRequest, UAMRequest, User
from app.numbering import next_year_code
from app.routers.uam_requests import (
    OPEN_STATUSES, _after_review, _effective_plant, _esign, _out, _plant_users,
    _validate_line, _validate_training,
)
from app.schemas import UAMAction, UAMBulkCreate, UAMBulkOut, UAMReassign

router = APIRouter(prefix="/api/uam/bulk", tags=["uam-bulk"])

APPROVAL_STAGES = (UAM_STATUS_PENDING_REVIEW, UAM_STATUS_PENDING_DEPARTMENT, UAM_STATUS_PENDING_QA)
BULK_STAGE_LABELS = {
    UAM_STATUS_PENDING_REVIEW: "Reviewer",
    UAM_STATUS_PENDING_DEPARTMENT: "Department approver",
    UAM_STATUS_PENDING_QA: "QA approver",
    UAM_STATUS_CORRECTION: "Initiator (correction)",
}
BULK_REASSIGN_STAGES = {
    # stage -> (column, stages in which it can still change, roles allowed)
    "reviewer": ("reviewer_id", (UAM_STATUS_PENDING_REVIEW,), (ROLE_HOD,)),
    "qa_approver": ("qa_approver_id", (UAM_STATUS_PENDING_REVIEW, UAM_STATUS_PENDING_QA), (ROLE_QA,)),
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _require_module(modules: Optional[list[str]]) -> None:
    if not module_selected(modules, MODULE_USER_REQUESTS):
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            f"{MODULE_LABELS[MODULE_USER_REQUESTS]} is not open in this session. Switch module or sign in again.")


def _lines(db: Session, bulk: UAMBulkRequest) -> list[UAMRequest]:
    return db.query(UAMRequest).filter(UAMRequest.bulk_id == bulk.id).order_by(UAMRequest.line_no).all()


def _stage_actor(bulk: UAMBulkRequest) -> Optional[str]:
    return {
        UAM_STATUS_PENDING_REVIEW: bulk.reviewer_id,
        UAM_STATUS_PENDING_DEPARTMENT: bulk.department_approver_id,
        UAM_STATUS_PENDING_QA: bulk.qa_approver_id,
        UAM_STATUS_CORRECTION: bulk.employee_id,
    }.get(bulk.status)


def _bulk_out(db: Session, bulk: UAMBulkRequest) -> UAMBulkOut:
    lines = [_out(l) for l in _lines(db, bulk)]
    data = {c.name: getattr(bulk, c.name) for c in UAMBulkRequest.__table__.columns}
    first = lines[0] if lines else None
    data.update({
        "training_completed": first.training_completed if first else None,
        "training_remark": first.training_remark if first else None,
        "training_attachment_id": first.training_attachment_id if first else None,
        "pending_stage": BULK_STAGE_LABELS.get(bulk.status),
        "pending_with": _stage_actor(bulk),
        "line_count": len(lines),
        "lines": lines,
    })
    return UAMBulkOut.model_validate(data)


def _get(db: Session, code: str) -> UAMBulkRequest:
    bulk = db.query(UAMBulkRequest).filter(UAMBulkRequest.bulk_code == code).first()
    if not bulk:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Bulk request not found")
    return bulk


def _can_see(db: Session, user: User, bulk: UAMBulkRequest) -> bool:
    if user.role == ROLE_ADMIN or user.employee_id in (
        bulk.employee_id, bulk.reviewer_id, bulk.department_approver_id, bulk.qa_approver_id,
    ):
        return True
    return db.query(UAMRequest.id).filter(
        UAMRequest.bulk_id == bulk.id, UAMRequest.it_executor_id == user.employee_id).first() is not None


def _require_stage_actor(bulk: UAMBulkRequest, user: User, stages: tuple) -> None:
    if bulk.status not in stages:
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            f"This action is not allowed while the bulk request is {bulk.status}")
    if _stage_actor(bulk) != user.employee_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This request is not assigned to you")


def _audit_line(db: Session, req: UAMRequest, user: User, action: str, description: str,
                old: Optional[str], new: Optional[str]) -> None:
    db.add(AuditLog(
        request_code=req.request_code, user_employee_id=user.employee_id, user_name=user.name,
        action=action, description=description, entity=f"Request {req.request_code}",
        field_name="Status", old_value=old, new_value=new, plant=req.plant,
    ))


def _audit_bulk(db: Session, bulk: UAMBulkRequest, user: User, action: str, description: str,
                old: Optional[str] = None, new: Optional[str] = None) -> None:
    db.add(AuditLog(
        request_code=bulk.bulk_code, user_employee_id=user.employee_id, user_name=user.name,
        action=action, description=description, entity=f"Bulk request {bulk.bulk_code}",
        field_name="Status" if new else None, old_value=old, new_value=new, plant=bulk.plant,
    ))


def _notify(db: Session, code: str, recipient: Optional[User], fallback: User, subject: str, body: str, ntype: str) -> None:
    who = recipient or fallback
    db.add(Notification(request_code=code, recipient_name=who.name, recipient_email=who.email,
                        subject=subject, body=body, type=ntype, status="SENT"))


def _notify_stage(db: Session, bulk: UAMBulkRequest, initiator: User) -> None:
    """Tell the person the bulk now waits on (one notification for the whole bulk)."""
    actor_id = _stage_actor(bulk)
    actor = db.query(User).filter(User.employee_id == actor_id).first() if actor_id else None
    if not actor:
        return
    stage = BULK_STAGE_LABELS[bulk.status]
    count = db.query(UAMRequest).filter(UAMRequest.bulk_id == bulk.id).count()
    _notify(db, bulk.bulk_code, actor, initiator,
            f"Action required ({stage}) - {bulk.bulk_code}",
            f"Bulk request {bulk.bulk_code} with {count} equipment requests raised by {bulk.employee_name} "
            f"is waiting for your action as {stage}.",
            "UAM_ACTION_REQUIRED")


def _release_to_it(db: Session, bulk: UAMBulkRequest, user: User, initiator: User) -> None:
    """Last approval done: lines go to their own IT executor, one notification each."""
    for line in _lines(db, bulk):
        old = line.status
        line.status = UAM_STATUS_PENDING_EXECUTION
        line.auth_reason = bulk.auth_reason
        _audit_line(db, line, user, "UAM_APPROVED",
                    f"{user.name}: bulk {bulk.bulk_code} approved; {line.request_code} released to IT ({old} -> "
                    f"{UAM_STATUS_PENDING_EXECUTION})", old, UAM_STATUS_PENDING_EXECUTION)
        executor = db.query(User).filter(User.employee_id == line.it_executor_id).first() if line.it_executor_id else None
        if executor:
            _notify(db, line.request_code, executor, initiator,
                    f"Action required (IT executor) - {line.request_code}",
                    f"{line.request_code}: {line.action} on {line.asset_code} raised by {line.employee_name}"
                    + (f" for {line.beneficiary_name}" if line.beneficiary_name else "")
                    + " is waiting for your action as IT executor.",
                    "UAM_ACTION_REQUIRED")


def _move(db: Session, bulk: UAMBulkRequest, user: User, new_status: str, action: str, reason: str,
          comment: Optional[str], rejection_reason: Optional[str] = ...) -> None:
    """Move the bulk and every line together, with an audit entry for each."""
    old = bulk.status
    bulk.status = new_status
    bulk.auth_reason = reason
    if rejection_reason is not ...:
        bulk.rejection_reason = rejection_reason
    text = f"{user.name}: {old} -> {new_status} (e-signed). Reason: {reason}"
    if comment:
        text += f". Comment: {comment}"
    _audit_bulk(db, bulk, user, action, text, old, new_status)
    for line in _lines(db, bulk):
        line_old = line.status
        line.status = new_status
        line.auth_reason = reason
        if rejection_reason is not ...:
            line.rejection_reason = rejection_reason
        _audit_line(db, line, user, action, f"[Bulk {bulk.bulk_code}] {text}", line_old, new_status)


def _check_assignees(db: Session, payload: UAMBulkCreate, user: User, plant: str) -> None:
    """Approvers must exist, hold the right role in this plant, and not be the initiator."""
    def check(emp_id: Optional[str], roles: tuple, label: str) -> None:
        if not emp_id:
            return
        u = db.query(User).filter(User.employee_id == emp_id, User.active.is_(True)).first()
        if not u or u.role not in roles or plant not in u.plants_list():
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Select an active {label} for this plant")
        if u.employee_id == user.employee_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The initiator cannot approve their own request")
    check(payload.reviewer_id, (ROLE_HOD,), "reviewer")
    check(payload.qa_approver_id, (ROLE_QA,), "QA approver")


# ---------------------------------------------------------------------------
# Create / read
# ---------------------------------------------------------------------------

@router.post("", response_model=UAMBulkOut, status_code=status.HTTP_201_CREATED)
def create_bulk(
    payload: UAMBulkCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission(PERM_CREATE_REQUEST)),
    token_plant: Optional[str] = Depends(get_current_plant),
    modules: Optional[list[str]] = Depends(get_session_modules),
):
    _require_module(modules)
    if current_user.role not in (ROLE_EMPLOYEE, ROLE_ADMIN):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only an initiator can create a request")
    plant = _effective_plant(current_user, token_plant)
    if payload.plant != plant:
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"You are logged in to plant {plant}")
    if not payload.reviewer_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Select a reviewer")
    if not payload.qa_approver_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Select a QA approver")
    _validate_training(db, payload)
    _check_assignees(db, payload, current_user, plant)
    templates = {line.template for line in payload.lines}
    # One template for every line keeps its name; a mix is shown as "MIXED"
    bulk_template = templates.pop() if len(templates) == 1 else "MIXED"

    prepared = []
    seen = set()
    for n, line in enumerate(payload.lines, start=1):
        try:
            line_asset_type = "EQUIPMENT" if line.template == "MANUFACTURING" else "SOFTWARE"
            beneficiary, holder, temporary_days, form_data = _validate_line(db, current_user, plant, line_asset_type, line)
            form_data["template"] = line.template
        except HTTPException as e:
            raise HTTPException(e.status_code, f"Line {n}: {e.detail}")
        key = (holder, line.asset_code, line.action)
        if key in seen:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                f"Line {n}: the same equipment, action and user appears twice in this bulk request")
        seen.add(key)
        open_dup = db.query(UAMRequest.request_code).filter(
            UAMRequest.asset_code == line.asset_code, UAMRequest.action == line.action,
            UAMRequest.status.in_(OPEN_STATUSES),
            or_(UAMRequest.beneficiary_employee_id == holder,
                (UAMRequest.beneficiary_employee_id.is_(None)) & (UAMRequest.employee_id == holder)),
        ).first()
        if open_dup:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                f"Line {n}: an open request ({open_dup[0]}) already exists for this equipment, action and user")
        executor_id = (line.it_executor_id or "").strip()
        if not executor_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Line {n}: select an IT executor")
        executor = db.query(User).filter(User.employee_id == executor_id, User.active.is_(True)).first()
        if not executor or executor.role not in (ROLE_IT, ROLE_ADMIN) or plant not in executor.plants_list():
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Line {n}: select an active IT executor for this plant")
        prepared.append((n, line, beneficiary, holder, temporary_days, form_data, executor_id, line_asset_type))

    reason = _esign(current_user, payload.auth_password, payload.auth_reason)
    code = next_year_code(db, UAMBulkRequest, "bulk_code")
    # The yearly sequence is shared with single requests: skip numbers used by either table
    while db.query(UAMRequest.id).filter(UAMRequest.request_code == code).first():
        code = f"{code[:3]}{int(code[3:]) + 1:06d}"
    bulk = UAMBulkRequest(
        bulk_code=code, employee_id=current_user.employee_id, employee_name=current_user.name,
        employee_email=current_user.email, template=bulk_template, plant=plant, reason=payload.reason,
        status=UAM_STATUS_PENDING_REVIEW, reviewer_id=payload.reviewer_id, department_approver_id=None,
        qa_approver_id=payload.qa_approver_id, auth_reason=reason,
    )
    db.add(bulk)
    db.flush()
    for n, line, beneficiary, holder, temporary_days, form_data, executor_id, line_asset_type in prepared:
        req = UAMRequest(
            request_code=f"{code}.{n}", bulk_id=bulk.id, line_no=n,
            employee_id=current_user.employee_id, employee_name=current_user.name, employee_email=current_user.email,
            template=line.template, asset_type=line_asset_type, asset_code=line.asset_code,
            requested_role=line.requested_role, action=line.action, plant=plant,
            reason=payload.reason, form_data=json.dumps(form_data),
            reviewer_id=bulk.reviewer_id, department_approver_id=bulk.department_approver_id,
            qa_approver_id=bulk.qa_approver_id, it_executor_id=executor_id,
            status=UAM_STATUS_PENDING_REVIEW, auth_reason=reason,
            for_others=line.for_others, **beneficiary,
            training_completed=payload.training_completed,
            training_remark=(payload.training_remark or "").strip() or None,
            training_attachment_id=payload.training_attachment_id,
            temporary_login=line.temporary_login, temporary_days=temporary_days,
        )
        db.add(req)
        db.flush()
        _audit_line(db, req, current_user, "UAM_REQUEST_SUBMITTED",
                    f"{current_user.name} submitted {req.request_code} as part of bulk {code} (e-signed). Reason: {reason}",
                    None, UAM_STATUS_PENDING_REVIEW)
    _audit_bulk(db, bulk, current_user, "UAM_BULK_SUBMITTED",
                f"{current_user.name} submitted bulk request {code} with {len(prepared)} equipment requests "
                f"(e-signed). Reason: {reason}", None, UAM_STATUS_PENDING_REVIEW)
    _notify_stage(db, bulk, current_user)
    db.commit(); db.refresh(bulk)
    return _bulk_out(db, bulk)


@router.get("", response_model=list[UAMBulkOut])
def list_bulk(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    pending_only: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    token_plant: Optional[str] = Depends(get_current_plant),
    modules: Optional[list[str]] = Depends(get_session_modules),
):
    if not module_selected(modules, MODULE_USER_REQUESTS):
        return []
    q = db.query(UAMBulkRequest).filter(UAMBulkRequest.plant == _effective_plant(current_user, token_plant))
    if pending_only:
        q = q.filter(UAMBulkRequest.status.in_(APPROVAL_STAGES))
    if current_user.role != ROLE_ADMIN:
        me = current_user.employee_id
        q = q.filter(
            (UAMBulkRequest.employee_id == me)
            | ((UAMBulkRequest.reviewer_id == me) & (UAMBulkRequest.status == UAM_STATUS_PENDING_REVIEW))
            | ((UAMBulkRequest.department_approver_id == me) & (UAMBulkRequest.status == UAM_STATUS_PENDING_DEPARTMENT))
            | ((UAMBulkRequest.qa_approver_id == me) & (UAMBulkRequest.status == UAM_STATUS_PENDING_QA))
        )
    if status_filter:
        q = q.filter(UAMBulkRequest.status == status_filter)
    return [_bulk_out(db, b) for b in q.order_by(UAMBulkRequest.created_at.desc()).all()]


@router.get("/{code}", response_model=UAMBulkOut)
def get_bulk(code: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
             modules: Optional[list[str]] = Depends(get_session_modules)):
    _require_module(modules)
    bulk = _get(db, code)
    if not _can_see(db, current_user, bulk):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You cannot view this request")
    return _bulk_out(db, bulk)


# ---------------------------------------------------------------------------
# Decisions: one action applies to the whole bulk
# ---------------------------------------------------------------------------

def _initiator(db: Session, bulk: UAMBulkRequest) -> User:
    return db.query(User).filter(User.employee_id == bulk.employee_id).first()


@router.post("/{code}/approve", response_model=UAMBulkOut)
def approve_bulk(code: str, payload: UAMAction, db: Session = Depends(get_db),
                 current_user: User = Depends(get_current_user),
                 modules: Optional[list[str]] = Depends(get_session_modules)):
    _require_module(modules)
    bulk = _get(db, code)
    _require_stage_actor(bulk, current_user, APPROVAL_STAGES)
    reason = _esign(current_user, payload.auth_password, payload.auth_reason)
    if bulk.status == UAM_STATUS_PENDING_REVIEW:
        new_status = _after_review(bulk)
    elif bulk.status == UAM_STATUS_PENDING_DEPARTMENT and bulk.qa_approver_id:
        new_status = UAM_STATUS_PENDING_QA
    else:
        new_status = UAM_STATUS_PENDING_EXECUTION
    initiator = _initiator(db, bulk)
    if new_status == UAM_STATUS_PENDING_EXECUTION:
        old = bulk.status
        bulk.status = UAM_STATUS_IN_EXECUTION
        bulk.auth_reason = reason
        text = (f"{current_user.name}: {old} -> {UAM_STATUS_IN_EXECUTION} (e-signed). Reason: {reason}"
                + (f". Comment: {payload.comment}" if payload.comment else ""))
        _audit_bulk(db, bulk, current_user, "UAM_APPROVED", text, old, UAM_STATUS_IN_EXECUTION)
        _release_to_it(db, bulk, current_user, initiator)
    else:
        _move(db, bulk, current_user, new_status, "UAM_APPROVED", reason, payload.comment)
        _notify_stage(db, bulk, initiator)
    db.commit(); db.refresh(bulk)
    return _bulk_out(db, bulk)


@router.post("/{code}/correction", response_model=UAMBulkOut)
def correction_bulk(code: str, payload: UAMAction, db: Session = Depends(get_db),
                    current_user: User = Depends(get_current_user),
                    modules: Optional[list[str]] = Depends(get_session_modules)):
    _require_module(modules)
    bulk = _get(db, code)
    _require_stage_actor(bulk, current_user, APPROVAL_STAGES)
    if not (payload.comment or "").strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A correction comment is required")
    reason = _esign(current_user, payload.auth_password, payload.auth_reason)
    _move(db, bulk, current_user, UAM_STATUS_CORRECTION, "CORRECTION_REQUIRED", reason, payload.comment,
          rejection_reason=payload.comment)
    _notify_stage(db, bulk, _initiator(db, bulk))
    db.commit(); db.refresh(bulk)
    return _bulk_out(db, bulk)


@router.post("/{code}/reject", response_model=UAMBulkOut)
def reject_bulk(code: str, payload: UAMAction, db: Session = Depends(get_db),
                current_user: User = Depends(get_current_user),
                modules: Optional[list[str]] = Depends(get_session_modules)):
    _require_module(modules)
    bulk = _get(db, code)
    _require_stage_actor(bulk, current_user, APPROVAL_STAGES)
    reason = _esign(current_user, payload.auth_password, payload.auth_reason)
    _move(db, bulk, current_user, UAM_STATUS_REJECTED, "UAM_REJECTED", reason, payload.comment,
          rejection_reason=payload.comment or reason)
    db.commit(); db.refresh(bulk)
    return _bulk_out(db, bulk)


@router.post("/{code}/resubmit", response_model=UAMBulkOut)
def resubmit_bulk(code: str, payload: UAMAction, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user),
                  modules: Optional[list[str]] = Depends(get_session_modules)):
    _require_module(modules)
    bulk = _get(db, code)
    _require_stage_actor(bulk, current_user, (UAM_STATUS_CORRECTION,))
    reason = _esign(current_user, payload.auth_password, payload.auth_reason)
    _move(db, bulk, current_user, UAM_STATUS_PENDING_REVIEW, "UAM_RESUBMITTED", reason, payload.comment,
          rejection_reason=None)
    _notify_stage(db, bulk, current_user)
    db.commit(); db.refresh(bulk)
    return _bulk_out(db, bulk)


@router.post("/{code}/cancel", response_model=UAMBulkOut)
def cancel_bulk(code: str, payload: UAMAction, db: Session = Depends(get_db),
                current_user: User = Depends(get_current_user),
                modules: Optional[list[str]] = Depends(get_session_modules)):
    _require_module(modules)
    bulk = _get(db, code)
    if bulk.employee_id != current_user.employee_id and current_user.role != ROLE_ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the initiator can cancel this request")
    if bulk.status not in APPROVAL_STAGES + (UAM_STATUS_CORRECTION,):
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "Only a bulk request that is still being approved can be cancelled as a whole; "
                            "once released to IT, cancel the individual requests")
    old = bulk.status
    bulk.status = UAM_STATUS_CANCELLED
    _audit_bulk(db, bulk, current_user, "UAM_CANCELLED", payload.comment or "Bulk request cancelled",
                old, UAM_STATUS_CANCELLED)
    for line in _lines(db, bulk):
        line_old = line.status
        line.status = UAM_STATUS_CANCELLED
        line.temp_password_enc = None
        _audit_line(db, line, current_user, "UAM_CANCELLED",
                    f"[Bulk {bulk.bulk_code}] " + (payload.comment or "Bulk request cancelled"),
                    line_old, UAM_STATUS_CANCELLED)
    db.commit(); db.refresh(bulk)
    return _bulk_out(db, bulk)


@router.post("/{code}/reassign", response_model=UAMBulkOut)
def reassign_bulk(code: str, payload: UAMReassign, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user),
                  modules: Optional[list[str]] = Depends(get_session_modules)):
    """Proxy user for a bulk: the initiator replaces the reviewer / department / QA approver."""
    _require_module(modules)
    bulk = _get(db, code)
    if bulk.employee_id != current_user.employee_id and current_user.role != ROLE_ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the initiator can change the assigned users")
    if payload.stage not in BULK_REASSIGN_STAGES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "Only the reviewer and QA approver can be changed on a bulk request; "
                            "IT executors are assigned per request")
    field, open_stages, roles = BULK_REASSIGN_STAGES[payload.stage]
    if bulk.status not in open_stages:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That stage is already completed or the request is closed")
    new_user = db.query(User).filter(User.employee_id == payload.new_user_id, User.active.is_(True)).first()
    if not new_user or new_user.role not in roles or bulk.plant not in new_user.plants_list():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Select an active user with the right role in this plant")
    if new_user.employee_id == bulk.employee_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The initiator cannot approve their own request")
    old = getattr(bulk, field)
    if old == new_user.employee_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That user is already assigned")
    reason = _esign(current_user, payload.auth_password, payload.auth_reason)
    setattr(bulk, field, new_user.employee_id)
    for line in _lines(db, bulk):
        setattr(line, field, new_user.employee_id)
    label = payload.stage.replace("_", " ").title()
    _audit_bulk(db, bulk, current_user, "UAM_REASSIGNED",
                f"{current_user.name} reassigned {label} from {old or 'unassigned'} to {new_user.employee_id} "
                f"(e-signed). Reason: {reason}")
    if _stage_actor(bulk) == new_user.employee_id:
        _notify_stage(db, bulk, _initiator(db, bulk))
    db.commit(); db.refresh(bulk)
    return _bulk_out(db, bulk)
