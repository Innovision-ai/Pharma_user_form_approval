"""Password Vault router.

Additions over the original:
  - update_entry: sets created_date to today + recomputes expiry_date
  - list_entries: generates a Notification row when an entry expires within 10 days
  - search param on list_entries
  - all create/update/delete actions are audit-logged (password never logged)
  - passwords never leave the server in list / create / update responses: they are
    revealed one entry at a time with a Google Authenticator (TOTP) code
"""
import time
from datetime import date, datetime, timedelta
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.constants import MODULE_GXP_IT
from app.deps import require_module, require_permission
from app.permissions import PERM_PASSWORD_VAULT
from app.timeutil import local_today
from app.config import VAULT_ENCRYPTION_KEY
from app.database import get_db
from app.deps import get_current_user
from app.models import Notification, PasswordVaultEntry, User
from pydantic import BaseModel, Field

from app.schemas import VaultEntryCreate, VaultEntryOut, VaultEntryUpdate
from app.audit import log_audit

router = APIRouter(prefix="/api/vault", tags=["vault"], dependencies=[Depends(require_module(MODULE_GXP_IT)), Depends(require_permission(PERM_PASSWORD_VAULT))])

EXPIRY_WARN_DAYS = 10


def _fernet() -> Fernet:
    key = VAULT_ENCRYPTION_KEY.encode()
    import base64
    try:
        return Fernet(key)
    except Exception:
        key = base64.urlsafe_b64encode(key[:32].ljust(32, b"="))
        return Fernet(key)


def _encrypt(plaintext: str) -> str:
    return _fernet().encrypt(plaintext.encode()).decode()


def _decrypt(ciphertext: str) -> str:
    try:
        return _fernet().decrypt(ciphertext.encode()).decode()
    except InvalidToken:
        return "***decryption-error***"


def _with_password(entry: PasswordVaultEntry) -> VaultEntryOut:
    # Masked: the password is only sent by /reveal after authenticator verification
    return VaultEntryOut.model_validate(entry)


# ---------------------------------------------------------------------------
# Google Authenticator (TOTP)
# ---------------------------------------------------------------------------

TOTP_ISSUER = "Pharma UAM Vault"
TOTP_MAX_FAILED = 5
TOTP_LOCK_MINUTES = 15
REVEAL_SECONDS = 30


class TotpCode(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


def _check_totp(db: Session, user: User, code: str, purpose: str) -> None:
    """Verify a 6-digit code (one step of clock drift), with replay protection and lockout."""
    import pyotp

    now = datetime.utcnow()
    if user.totp_locked_until and user.totp_locked_until > now:
        mins = int((user.totp_locked_until - now).total_seconds() // 60) + 1
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            f"Too many wrong codes. Try again in {mins} minute(s).")
    if not user.totp_secret_enc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Set up Google Authenticator first")
    totp = pyotp.TOTP(_decrypt(user.totp_secret_enc))
    ts = int(time.time())
    matched = None
    for drift in (0, -1, 1):
        if totp.at(ts + 30 * drift) == code:
            matched = ts // 30 + drift
            break
    if matched is None or (user.totp_last_step is not None and matched <= user.totp_last_step):
        user.totp_failed = (user.totp_failed or 0) + 1
        locked = user.totp_failed >= TOTP_MAX_FAILED
        if locked:
            user.totp_locked_until = now + timedelta(minutes=TOTP_LOCK_MINUTES)
            user.totp_failed = 0
        db.commit()
        log_audit(db, user, "VAULT_TOTP_FAILED",
                  f"Wrong authenticator code ({purpose})" + (f"; locked for {TOTP_LOCK_MINUTES} min" if locked else ""),
                  entity=f"User:{user.employee_id}")
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or already used authenticator code")
    user.totp_last_step = matched
    user.totp_failed = 0
    user.totp_locked_until = None
    db.commit()


@router.get("/authenticator")
def authenticator_status(current_user: User = Depends(get_current_user)):
    return {"enabled": bool(current_user.totp_enabled), "reveal_seconds": REVEAL_SECONDS}


@router.post("/authenticator/setup")
def authenticator_setup(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Start (or restart, while not yet enabled) setup: returns the QR code to scan."""
    import io

    import pyotp
    import segno

    if current_user.totp_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "Google Authenticator is already set up. Ask an Admin to reset it.")
    secret = pyotp.random_base32()
    current_user.totp_secret_enc = _encrypt(secret)
    current_user.totp_last_step = None
    db.commit()
    uri = pyotp.TOTP(secret).provisioning_uri(name=current_user.employee_id, issuer_name=TOTP_ISSUER)
    buf = io.BytesIO()
    segno.make(uri, error="m").save(buf, kind="svg", scale=5, border=2, xmldecl=False)
    log_audit(db, current_user, "VAULT_TOTP_SETUP_STARTED", "Authenticator setup started",
              entity=f"User:{current_user.employee_id}")
    return {"secret": secret, "otpauth_uri": uri, "qr_svg": buf.getvalue().decode()}


@router.post("/authenticator/enable")
def authenticator_enable(payload: TotpCode, db: Session = Depends(get_db),
                         current_user: User = Depends(get_current_user)):
    if current_user.totp_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, "Google Authenticator is already set up")
    _check_totp(db, current_user, payload.code, "setup")
    current_user.totp_enabled = True
    db.commit()
    log_audit(db, current_user, "VAULT_TOTP_ENABLED", "Google Authenticator set up for the password vault",
              entity=f"User:{current_user.employee_id}", field="Authenticator", old="Not set up", new="Enabled")
    return {"enabled": True}


@router.post("/{entry_id}/reveal")
def reveal_password(entry_id: int, payload: TotpCode, db: Session = Depends(get_db),
                    current_user: User = Depends(get_current_user)):
    """View-only reveal of one entry's password after a valid authenticator code."""
    entry = db.query(PasswordVaultEntry).filter(PasswordVaultEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Vault entry not found")
    if entry.owner_employee_id != current_user.employee_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only view your own vault entries")
    if not current_user.totp_enabled:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Set up Google Authenticator first")
    _check_totp(db, current_user, payload.code, f"reveal {entry.equipment_code}")
    log_audit(db, current_user, "VAULT_PASSWORD_VIEWED",
              f"Vault password viewed for {entry.equipment_name} ({entry.equipment_code}) after authenticator verification",
              entity=f"Vault:{entry.equipment_code}")
    return {"id": entry.id, "password": _decrypt(entry.encrypted_password), "reveal_seconds": REVEAL_SECONDS}


def _maybe_notify(db: Session, entry: PasswordVaultEntry, user: User) -> None:
    """Create a Notification row if entry expires within EXPIRY_WARN_DAYS and one doesn't exist yet."""
    if not entry.expiry_date:
        return
    days_left = (entry.expiry_date - local_today()).days
    if days_left > EXPIRY_WARN_DAYS or days_left < 0:
        return

    # Check for duplicate notification (same request_code pattern)
    notif_code = f"VAULT-{entry.id}-EXPIRY"
    existing = db.query(Notification).filter(
        Notification.request_code == notif_code,
        Notification.type == "VAULT_EXPIRY",
        Notification.status != "RESOLVED",
    ).first()
    if existing:
        return

    subject = (
        f"Password expiring in {days_left} day(s): {entry.equipment_name}"
        if days_left >= 0
        else f"Password EXPIRED: {entry.equipment_name}"
    )
    body = (
        f"The vault entry for equipment '{entry.equipment_name}' (code: {entry.equipment_code}) "
        f"will expire on {entry.expiry_date.strftime('%d/%m/%Y')}. Please change the password and "
        f"update the vault entry."
    )
    notif = Notification(
        request_code=notif_code,
        recipient_name=user.name,
        recipient_email=user.email,
        subject=subject,
        body=body,
        type="VAULT_EXPIRY",
        status="PENDING",
    )
    db.add(notif)
    db.commit()


def sweep_expiry_notifications(db: Session) -> int:
    """Raise the 10-day expiry notification for every owner's entries (run on
    dashboard / notification loads so it does not depend on opening the vault)."""
    soon = local_today() + timedelta(days=EXPIRY_WARN_DAYS)
    entries = db.query(PasswordVaultEntry).filter(
        PasswordVaultEntry.expiry_date.isnot(None),
        PasswordVaultEntry.expiry_date <= soon,
        PasswordVaultEntry.expiry_date >= local_today(),
    ).all()
    owners = {u.employee_id: u for u in db.query(User).filter(
        User.employee_id.in_({e.owner_employee_id for e in entries})).all()} if entries else {}
    raised = 0
    for entry in entries:
        owner = owners.get(entry.owner_employee_id)
        if owner:
            before = db.query(Notification).count()
            _maybe_notify(db, entry, owner)
            raised += db.query(Notification).count() - before
    return raised


def _resolve_notifications(db: Session, entry: PasswordVaultEntry) -> None:
    """Password changed: close the open expiry notification so the next cycle can raise a new one."""
    db.query(Notification).filter(
        Notification.request_code == f"VAULT-{entry.id}-EXPIRY",
        Notification.type == "VAULT_EXPIRY",
        Notification.status != "RESOLVED",
    ).update({Notification.status: "RESOLVED"}, synchronize_session=False)


@router.get("", response_model=list[VaultEntryOut])
def list_entries(
    search: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = (
        db.query(PasswordVaultEntry)
        .filter(PasswordVaultEntry.owner_employee_id == current_user.employee_id)
    )
    if search:
        like = f"%{search.lower()}%"
        q = q.filter(
            (PasswordVaultEntry.equipment_name.ilike(like)) |
            (PasswordVaultEntry.equipment_code.ilike(like))
        )
    entries = q.order_by(PasswordVaultEntry.equipment_code).all()

    result = []
    for entry in entries:
        _maybe_notify(db, entry, current_user)
        out = _with_password(entry)
        # Annotate expiry flag
        if entry.expiry_date:
            days_left = (entry.expiry_date - local_today()).days
            if days_left < 0:
                out.expiry_flag = "expired"
            elif days_left <= EXPIRY_WARN_DAYS:
                out.expiry_flag = f"expiring_in_{days_left}d"
        result.append(out)
    return result


@router.post("", response_model=VaultEntryOut, status_code=status.HTTP_201_CREATED)
def create_entry(
    payload: VaultEntryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    expiry_date = None
    if payload.expiry_days:
        expiry_date = payload.created_date + timedelta(days=payload.expiry_days)
    entry = PasswordVaultEntry(
        owner_employee_id=current_user.employee_id,
        equipment_code=payload.equipment_code,
        equipment_name=payload.equipment_name,
        encrypted_password=_encrypt(payload.password),
        created_date=payload.created_date,
        expiry_days=payload.expiry_days,
        expiry_date=expiry_date,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    log_audit(
        db, current_user, "VAULT_CREATED",
        f"Vault entry created for {entry.equipment_name} ({entry.equipment_code})",
        entity=f"Vault:{entry.equipment_code}", field="Status", old=None, new="Created",
    )
    return _with_password(entry)


@router.put("/{entry_id}", response_model=VaultEntryOut)
def update_entry(
    entry_id: int,
    payload: VaultEntryUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = db.query(PasswordVaultEntry).filter(PasswordVaultEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Vault entry not found")
    if entry.owner_employee_id != current_user.employee_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only update your own vault entries")

    old_date = entry.created_date
    old_expiry = entry.expiry_date

    # Update password and reset the creation/last-updated date to today
    entry.encrypted_password = _encrypt(payload.password)
    entry.created_date = local_today()
    _resolve_notifications(db, entry)
    entry.expiry_days = payload.expiry_days
    if payload.expiry_days:
        entry.expiry_date = entry.created_date + timedelta(days=payload.expiry_days)
    else:
        entry.expiry_date = None

    db.commit()
    db.refresh(entry)

    log_audit(
        db, current_user, "VAULT_UPDATED",
        f"Vault entry updated for {entry.equipment_name} ({entry.equipment_code}) — password changed",
        entity=f"Vault:{entry.equipment_code}", field="Password", old="[hidden]", new="[hidden]",
    )
    log_audit(
        db, current_user, "VAULT_UPDATED",
        f"Vault entry created/updated date changed",
        entity=f"Vault:{entry.equipment_code}", field="Created/Updated Date",
        old=old_date,
        new=entry.created_date,
    )
    if old_expiry != entry.expiry_date:
        log_audit(
            db, current_user, "VAULT_UPDATED",
            f"Vault entry expiry date changed",
            entity=f"Vault:{entry.equipment_code}", field="Expiry Date",
            old=old_expiry,
            new=entry.expiry_date,
        )
    return _with_password(entry)


@router.delete("/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(
    entry_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = db.query(PasswordVaultEntry).filter(PasswordVaultEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Vault entry not found")
    if entry.owner_employee_id != current_user.employee_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only delete your own vault entries")
    name = entry.equipment_name
    code = entry.equipment_code
    db.delete(entry)
    db.commit()
    log_audit(
        db, current_user, "VAULT_DELETED",
        f"Vault entry deleted for {name} ({code})",
        entity=f"Vault:{code}", field="Status", old="Active", new="Deleted",
    )
