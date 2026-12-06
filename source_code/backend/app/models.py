from datetime import datetime, date
from typing import Optional

from sqlalchemy import Boolean, Date, DateTime, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(160))
    department: Mapped[str] = mapped_column(String(80))
    plant: Mapped[str] = mapped_column(String(20), default="P1")
    plants: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)  # comma-sep multi-plant
    role: Mapped[str] = mapped_column(String(20))
    hashed_password: Mapped[str] = mapped_column(String(255), default="")
    action_pin: Mapped[str] = mapped_column(String(20), default="0000")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Password policy fields (additive)
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0)
    locked: Mapped[bool] = mapped_column(Boolean, default=False)
    password_changed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    password_history: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # JSON list of previous hashes
    auth_source: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)  # LOCAL | DIRECTORY
    # Google Authenticator (TOTP) for the password vault; secret Fernet-encrypted
    totp_secret_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    totp_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    totp_last_step: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # replay protection
    totp_failed: Mapped[int] = mapped_column(Integer, default=0)
    totp_locked_until: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    def plants_list(self) -> list[str]:
        base = [p.strip() for p in (self.plants or "").split(",") if p.strip()]
        if self.plant and self.plant not in base:
            base.insert(0, self.plant)
        return base


class Equipment(Base):
    __tablename__ = "equipment"

    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_code: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(160))
    type: Mapped[str] = mapped_column(String(40), default="Hardware")
    location: Mapped[str] = mapped_column(String(80))
    plant: Mapped[str] = mapped_column(String(20), default="P1")
    allowed_roles: Mapped[str] = mapped_column(Text)  # comma-separated role names
    validation_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)  # validation completion date
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    created_by: Mapped[str] = mapped_column(String(120))

    # Extended computerized system fields (Phase 1)
    system_id: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    system_type: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)  # HMI|SCADA|Software|DCS|Data Logger|Other
    make: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    model_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    application_name: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    gamp_category: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)  # 1|2|3|4|5
    usp_classification: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    validation_status: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)  # validated|under_validation
    initial_validation_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    latest_validation_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    periodic_review_frequency: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # months
    backup_include: Mapped[bool] = mapped_column(Boolean, default=False)
    computer_system_id: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    remarks: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    instrument_ids: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Instrument / Equipment / Connected Instrument IDs
    hostname: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(45), nullable=True)  # IPv4 or IPv6

    def roles_list(self) -> list[str]:
        return [r.strip() for r in self.allowed_roles.split(",") if r.strip()]


class Approver(Base):
    __tablename__ = "approvers"

    id: Mapped[int] = mapped_column(primary_key=True)
    approver_code: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(20))  # HOD | QA
    department: Mapped[str] = mapped_column(String(80))
    email: Mapped[str] = mapped_column(String(160))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class AccessRequest(Base):
    __tablename__ = "access_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    request_code: Mapped[str] = mapped_column(String(20), unique=True, index=True)

    employee_id: Mapped[str] = mapped_column(String(20))
    employee_name: Mapped[str] = mapped_column(String(120))
    employee_email: Mapped[str] = mapped_column(String(160))
    employee_department: Mapped[str] = mapped_column(String(80))

    equipment_code: Mapped[str] = mapped_column(String(20))
    equipment_name: Mapped[str] = mapped_column(String(160))
    requested_role: Mapped[str] = mapped_column(String(60))

    hod_id: Mapped[str] = mapped_column(String(20))
    hod_name: Mapped[str] = mapped_column(String(120))
    hod_email: Mapped[str] = mapped_column(String(160))
    qa_id: Mapped[str] = mapped_column(String(20))
    qa_name: Mapped[str] = mapped_column(String(120))
    qa_email: Mapped[str] = mapped_column(String(160))

    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20))

    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    rejected_stage: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)

    user_login_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    temporary_password: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    it_submitted_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    user_acknowledged: Mapped[bool] = mapped_column(Boolean, default=False)
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    acknowledged_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow
    )


class UAMRequest(Base):
    """Generalized UAM request kept separate from the legacy access workflow."""
    __tablename__ = "uam_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    request_code: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    employee_id: Mapped[str] = mapped_column(String(20), index=True)
    employee_name: Mapped[str] = mapped_column(String(120))
    employee_email: Mapped[str] = mapped_column(String(160))
    template: Mapped[str] = mapped_column(String(30))
    asset_type: Mapped[str] = mapped_column(String(20))
    asset_code: Mapped[str] = mapped_column(String(40), index=True)
    requested_role: Mapped[str] = mapped_column(String(60))
    action: Mapped[str] = mapped_column(String(30))
    plant: Mapped[str] = mapped_column(String(20), index=True)
    reason: Mapped[str] = mapped_column(Text)
    form_data: Mapped[str] = mapped_column(Text, default="{}")
    reviewer_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    department_approver_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    qa_approver_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    it_executor_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    status: Mapped[str] = mapped_column(String(40), index=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    auth_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # reason given at the last e-signature
    # Request for others: the person whose account is created / changed
    for_others: Mapped[bool] = mapped_column(Boolean, default=False)
    beneficiary_employee_id: Mapped[Optional[str]] = mapped_column(String(40), nullable=True, index=True)
    beneficiary_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    beneficiary_email: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    beneficiary_department: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    # Training acknowledgement: YES (optional attachment) or NA (remark required)
    training_completed: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    training_remark: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    training_attachment_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Temporary login: a deactivation request is raised automatically on expiry
    temporary_login: Mapped[bool] = mapped_column(Boolean, default=False)
    temporary_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    access_expires_on: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    auto_deactivation_code: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    # Temporary password set by IT: encrypted, shown once to the acknowledging initiator, then wiped
    temp_password_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Bulk request line: link to uam_bulk_requests.id and position (request_code = "<bulk_code>.<line_no>")
    bulk_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    line_no: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class UAMBulkRequest(Base):
    """Header of a bulk request: several equipment lines (UAMRequest rows with bulk_id)
    that share one reviewer / department approver / QA approver and are approved,
    rejected or sent back as a single unit. After the last approval the lines are
    handled one by one by their own IT executor."""
    __tablename__ = "uam_bulk_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    bulk_code: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    employee_id: Mapped[str] = mapped_column(String(20), index=True)
    employee_name: Mapped[str] = mapped_column(String(120))
    employee_email: Mapped[str] = mapped_column(String(160))
    template: Mapped[str] = mapped_column(String(30))
    plant: Mapped[str] = mapped_column(String(20), index=True)
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(40), index=True)
    reviewer_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    department_approver_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    qa_approver_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    auth_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class Attachment(Base):
    """Small uploaded files (training evidence, deviation records). Stored in the
    database because the serverless host has no persistent disk."""
    __tablename__ = "attachments"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_employee_id: Mapped[str] = mapped_column(String(20), index=True)
    filename: Mapped[str] = mapped_column(String(200))
    content_type: Mapped[str] = mapped_column(String(100))
    size: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    purpose: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    request_code: Mapped[Optional[str]] = mapped_column(String(20), nullable=True, index=True)
    user_employee_id: Mapped[str] = mapped_column(String(20))
    user_name: Mapped[str] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(Text)
    timestamp: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    # Change tracking (additive): which record/field changed, old and new value
    entity: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    field_name: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    old_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    new_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    plant: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    request_code: Mapped[str] = mapped_column(String(20), index=True)
    recipient_name: Mapped[str] = mapped_column(String(120))
    recipient_email: Mapped[str] = mapped_column(String(160))
    subject: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    type: Mapped[str] = mapped_column(String(60))
    status: Mapped[str] = mapped_column(String(20), default="SENT")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


# ---------- Asset Creation Workflow ----------

class AssetCreationRequest(Base):
    __tablename__ = "asset_creation_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    request_code: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    employee_id: Mapped[str] = mapped_column(String(20), index=True)
    employee_name: Mapped[str] = mapped_column(String(120))
    employee_email: Mapped[str] = mapped_column(String(160))

    # Asset fields submitted by inventory requestor
    system_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    system_id: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    system_type: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    make: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    model_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    primary_function: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    application_name: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    gamp_category: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    department: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    location: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    usp_classification: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    db_server_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    computer_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    validation_summary_report_no: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    approval_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    change_control_no: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)

    # Workflow assignments
    reviewer_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    it_executor_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    qa_approver_id: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)

    plant: Mapped[str] = mapped_column(String(20), default="P1")
    # CREATE (default) or RETIRE; linked to Equipment.equipment_code for cross validation
    request_type: Mapped[Optional[str]] = mapped_column(String(10), nullable=True, default="CREATE")
    equipment_code: Mapped[Optional[str]] = mapped_column(String(20), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(30), index=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    form_data: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# ---------- Operational Schedule Modules ----------

class PeriodicReviewEntry(Base):
    __tablename__ = "periodic_review_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_code: Mapped[str] = mapped_column(String(20), index=True)
    last_review_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    next_review_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    review_frequency_months: Mapped[int] = mapped_column(Integer, default=12)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    updated_by: Mapped[str] = mapped_column(String(120), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class PeriodicReviewHistory(Base):
    """One row per completed periodic review (like PM history)."""
    __tablename__ = "periodic_review_history"

    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_code: Mapped[str] = mapped_column(String(20), index=True)
    review_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    next_due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    frequency_months: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    overdue: Mapped[bool] = mapped_column(Boolean, default=False)
    breakdown_details: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Breakdown / QMS details
    deviation_no: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    attachment_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    performed_by: Mapped[str] = mapped_column(String(120))
    performed_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class BackupScheduleEntry(Base):
    __tablename__ = "backup_schedule_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_code: Mapped[str] = mapped_column(String(20), index=True)
    last_backup_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    next_backup_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    frequency_days: Mapped[int] = mapped_column(Integer, default=30)  # legacy; frequency_hours is authoritative
    frequency_hours: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    last_backup_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    next_backup_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    backup_path: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    updated_by: Mapped[str] = mapped_column(String(120), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class PreventiveMaintenanceEntry(Base):
    __tablename__ = "preventive_maintenance_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_code: Mapped[str] = mapped_column(String(20), index=True)
    last_pm_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    next_pm_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    frequency_months: Mapped[int] = mapped_column(Integer, default=6)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    updated_by: Mapped[str] = mapped_column(String(120), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# ---------- Password Vault ----------

class PasswordVaultEntry(Base):
    __tablename__ = "password_vault_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_employee_id: Mapped[str] = mapped_column(String(20), index=True)
    equipment_code: Mapped[str] = mapped_column(String(20))
    equipment_name: Mapped[str] = mapped_column(String(160))
    encrypted_password: Mapped[str] = mapped_column(Text)
    created_date: Mapped[date] = mapped_column(Date)
    expiry_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    expiry_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# ---------- Role management ----------

class RolePermission(Base):
    """One granted leaf permission (see app.permissions.CATALOG) for one role."""
    __tablename__ = "role_permissions"
    __table_args__ = (UniqueConstraint("role", "permission"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    role: Mapped[str] = mapped_column(String(20), index=True)
    permission: Mapped[str] = mapped_column(String(80))


class UserPermissionOverride(Base):
    """Per-user change to the role default: granted=True adds a permission the role
    does not have, granted=False removes one it does (app.permissions.user_permissions)."""
    __tablename__ = "user_permission_overrides"
    __table_args__ = (UniqueConstraint("employee_id", "permission"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[str] = mapped_column(String(20), index=True)
    permission: Mapped[str] = mapped_column(String(80))
    granted: Mapped[bool] = mapped_column(Boolean)
