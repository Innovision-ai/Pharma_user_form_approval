from datetime import date, datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


# ---------- Users ----------

class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    employee_id: str
    name: str
    email: str
    department: str
    plant: str
    plants: list[str] = Field(default_factory=list)
    role: str
    active: bool
    action_pin: str
    locked: bool = False
    auth_source: Optional[str] = None
    totp_enabled: bool = False
    # Populated by /api/users/me only
    selected_plant: Optional[str] = None
    password_expired: bool = False
    allowed_modules: list[str] = Field(default_factory=list)
    selected_modules: list[str] = Field(default_factory=list)
    # Granted permission keys (see app.permissions.CATALOG)
    permissions: list[str] = Field(default_factory=list)

    @field_validator("plants", mode="before")
    @classmethod
    def split_plants(cls, v):
        if isinstance(v, str):
            return [p.strip() for p in v.split(",") if p.strip()]
        if v is None:
            return []
        return v


class UserCreate(BaseModel):
    employee_id: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    department: str = Field(min_length=1, max_length=80)
    plant: str = Field(default="P1", max_length=20)
    plants: list[str] = Field(default_factory=list)
    role: str = Field(pattern="^(EMPLOYEE|HOD|QA|ADMIN|IT|INVENTORY_REQUESTOR)$")
    active: bool = True
    password: Optional[str] = Field(default=None, max_length=100)
    auth_source: Optional[str] = Field(default="LOCAL", max_length=20)


class UserImportRow(BaseModel):
    """One user fetched from Active Directory / ERP (CSV export for now)."""
    employee_id: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    department: str = Field(min_length=1, max_length=80)
    plant: str = Field(default="P1", max_length=20)
    plants: list[str] = Field(default_factory=list)
    role: str = Field(default="EMPLOYEE", pattern="^(EMPLOYEE|HOD|QA|ADMIN|IT|INVENTORY_REQUESTOR)$")
    password: Optional[str] = Field(default=None, max_length=100)


class UserImportRequest(BaseModel):
    users: list[UserImportRow] = Field(min_length=1, max_length=500)


class UserUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    department: str = Field(min_length=1, max_length=80)
    plant: str = Field(max_length=20)
    plants: list[str] = Field(default_factory=list)
    role: str = Field(pattern="^(EMPLOYEE|HOD|QA|ADMIN|IT|INVENTORY_REQUESTOR)$")


# ---------- Equipment ----------

class EquipmentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    type: str = Field(default="Hardware", max_length=40)
    location: str = Field(min_length=1, max_length=80)
    plant: str = Field(default="P1", max_length=20)
    allowed_roles: list[str] = Field(min_length=1)
    validation_date: Optional[date] = None  # validation completion date, set once validated
    # Extended computerized system fields
    system_id: Optional[str] = None
    system_type: Optional[str] = None
    make: Optional[str] = None
    model_name: Optional[str] = None
    application_name: Optional[str] = None
    gamp_category: Optional[str] = None
    usp_classification: Optional[str] = None
    validation_status: Optional[str] = None
    initial_validation_date: Optional[date] = None
    latest_validation_date: Optional[date] = None
    periodic_review_frequency: Optional[int] = None
    backup_include: bool = False
    computer_system_id: Optional[str] = None
    remarks: Optional[str] = None
    instrument_ids: Optional[str] = None
    hostname: Optional[str] = Field(default=None, max_length=120)
    ip_address: Optional[str] = Field(default=None, max_length=45)

    @field_validator("allowed_roles")
    @classmethod
    def strip_roles(cls, v: list[str]) -> list[str]:
        cleaned = [r.strip() for r in v if r.strip()]
        if not cleaned:
            raise ValueError("At least one allowed role is required")
        return cleaned


class EquipmentUpdate(EquipmentCreate):
    pass


class EquipmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    equipment_code: str
    name: str
    type: str
    location: str
    plant: str
    allowed_roles: list[str]
    validation_date: Optional[date] = None
    active: bool
    created_at: datetime
    created_by: str
    # Extended fields
    system_id: Optional[str] = None
    system_type: Optional[str] = None
    make: Optional[str] = None
    model_name: Optional[str] = None
    application_name: Optional[str] = None
    gamp_category: Optional[str] = None
    usp_classification: Optional[str] = None
    validation_status: Optional[str] = None
    initial_validation_date: Optional[date] = None
    latest_validation_date: Optional[date] = None
    periodic_review_frequency: Optional[int] = None
    backup_include: bool = False
    computer_system_id: Optional[str] = None
    remarks: Optional[str] = None
    instrument_ids: Optional[str] = None
    hostname: Optional[str] = Field(default=None, max_length=120)
    ip_address: Optional[str] = Field(default=None, max_length=45)

    @field_validator("allowed_roles", mode="before")
    @classmethod
    def split_roles(cls, v):
        if isinstance(v, str):
            return [r.strip() for r in v.split(",") if r.strip()]
        return v


# ---------- Approvers ----------

class ApproverCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    type: str = Field(pattern="^(HOD|QA)$")
    department: str = Field(min_length=1, max_length=80)
    email: EmailStr


class ApproverUpdate(ApproverCreate):
    pass


class ApproverOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    approver_code: str
    name: str
    type: str
    department: str
    email: str
    active: bool
    created_at: datetime


class StatusToggle(BaseModel):
    active: bool


# ---------- Access Requests ----------

class RequestCreate(BaseModel):
    equipment_code: str
    requested_role: str
    hod_id: str
    qa_id: str
    reason: str = Field(min_length=1, max_length=2000)


class RequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    request_code: str
    employee_id: str
    employee_name: str
    employee_email: str
    employee_department: str
    equipment_code: str
    equipment_name: str
    requested_role: str
    hod_id: str
    hod_name: str
    hod_email: str
    qa_id: str
    qa_name: str
    qa_email: str
    reason: str
    status: str
    rejection_reason: Optional[str] = None
    rejected_stage: Optional[str] = None

    user_login_id: Optional[str] = None
    temporary_password: Optional[str] = None
    it_submitted_at: Optional[datetime] = None
    user_acknowledged: bool
    acknowledged_at: Optional[datetime] = None
    acknowledged_by: Optional[str] = None

    created_at: datetime
    updated_at: datetime


class RejectRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=2000)
    pin: str = Field(min_length=1, max_length=50)


class ActionPin(BaseModel):
    pin: str = Field(min_length=1, max_length=50)


class ActionAuth(BaseModel):
    username: str = Field(min_length=1, max_length=20)
    pin: str = Field(min_length=1, max_length=50)


class ITGrantAccess(BaseModel):
    user_login_id: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=100)
    notes: Optional[str] = Field(default=None, max_length=2000)
    pin: str = Field(min_length=1, max_length=50)


class UserAcknowledge(BaseModel):
    username: str = Field(min_length=1, max_length=20)
    pin: str = Field(min_length=1, max_length=50)


# ---------- Audit ----------

class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    request_code: Optional[str] = None
    user_employee_id: str
    user_name: str
    action: str
    description: str
    timestamp: datetime
    entity: Optional[str] = None
    field_name: Optional[str] = None
    old_value: Optional[str] = None
    new_value: Optional[str] = None
    plant: Optional[str] = None


# ---------- Notifications ----------

class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    request_code: str
    recipient_name: str
    recipient_email: str
    subject: str
    body: str
    type: str
    status: str
    created_at: datetime


# ---------- UAM ----------

class UAMRequestCreate(BaseModel):
    template: str = Field(pattern="^(MANUFACTURING|QC|ERP|FOLDER_PROJECT)$")
    asset_type: str = Field(pattern="^(EQUIPMENT|SOFTWARE|FOLDER)$")
    asset_code: str = Field(min_length=1, max_length=40)
    requested_role: str
    action: str = Field(pattern="^(CREATE|MODIFY|DEACTIVATE|ACTIVATE|UNLOCK|CHANGE_PASSWORD)$")
    reason: str = Field(min_length=1, max_length=2000)
    reviewer_id: Optional[str] = None
    department_approver_id: Optional[str] = None
    qa_approver_id: Optional[str] = None
    it_executor_id: Optional[str] = None
    plant: str = "P1"
    form_data: dict = Field(default_factory=dict)
    # E-signature: the initiator's own password + reason, verified on submit
    auth_password: Optional[str] = Field(default=None, max_length=100)
    auth_reason: Optional[str] = Field(default=None, max_length=2000)
    # Request for others (new joiner, service / validation engineer, ...)
    for_others: bool = False
    beneficiary_employee_id: Optional[str] = Field(default=None, max_length=40)
    beneficiary_name: Optional[str] = Field(default=None, max_length=120)
    beneficiary_email: Optional[str] = Field(default=None, max_length=160)
    beneficiary_department: Optional[str] = Field(default=None, max_length=80)
    # "Are all required trainings completed?" YES (optional attachment) / NA (remark required)
    training_completed: Optional[str] = Field(default=None, pattern="^(YES|NA)$")
    training_remark: Optional[str] = Field(default=None, max_length=2000)
    training_attachment_id: Optional[int] = None
    # Temporary login: deactivation raised automatically after 10 or 15 days
    temporary_login: bool = False
    temporary_days: Optional[int] = None


class UAMReassign(BaseModel):
    """Proxy user: the initiator replaces an assignee who is absent."""
    stage: str = Field(pattern="^(reviewer|department_approver|qa_approver|it_executor)$")
    new_user_id: str = Field(min_length=1, max_length=20)
    auth_password: Optional[str] = Field(default=None, max_length=100)
    auth_reason: Optional[str] = Field(default=None, max_length=2000)


class SelfDeactivateRequest(BaseModel):
    """A user asks for all of their own access to be deactivated."""
    reason: str = Field(min_length=1, max_length=2000)
    reviewer_id: str = Field(min_length=1, max_length=20)
    it_executor_id: Optional[str] = Field(default=None, max_length=20)
    auth_password: Optional[str] = Field(default=None, max_length=100)
    auth_reason: Optional[str] = Field(default=None, max_length=2000)


class UAMAction(BaseModel):
    comment: Optional[str] = Field(default=None, max_length=2000)
    # Credentials the IT executor creates on the target system (execute step)
    user_login_id: Optional[str] = Field(default=None, max_length=100)
    password: Optional[str] = Field(default=None, max_length=100)
    # E-signature of the user performing the action
    auth_password: Optional[str] = Field(default=None, max_length=100)
    auth_reason: Optional[str] = Field(default=None, max_length=2000)


class PlantOut(BaseModel):
    code: str
    name: str
    active: bool = True


class UAMRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    request_code: str
    employee_id: str
    employee_name: str
    employee_email: str
    template: str
    asset_type: str
    asset_code: str
    requested_role: str
    action: str
    plant: str
    reason: str
    status: str
    form_data: dict = Field(default_factory=dict)
    reviewer_id: Optional[str] = None
    department_approver_id: Optional[str] = None
    qa_approver_id: Optional[str] = None
    it_executor_id: Optional[str] = None
    rejection_reason: Optional[str] = None
    auth_reason: Optional[str] = None
    for_others: bool = False
    beneficiary_employee_id: Optional[str] = None
    beneficiary_name: Optional[str] = None
    beneficiary_email: Optional[str] = None
    beneficiary_department: Optional[str] = None
    training_completed: Optional[str] = None
    training_remark: Optional[str] = None
    training_attachment_id: Optional[int] = None
    temporary_login: bool = False
    temporary_days: Optional[int] = None
    access_expires_on: Optional[date] = None
    auto_deactivation_code: Optional[str] = None
    # True while a temporary password is waiting to be shown at acknowledgement (never the value)
    has_temp_password: bool = False
    # Bulk request line: bulk_code is the shared ID the approvers see; request_code is "<bulk_code>.<line_no>"
    bulk_id: Optional[int] = None
    bulk_code: Optional[str] = None
    line_no: Optional[int] = None
    # Who / which stage the request currently waits on
    pending_stage: Optional[str] = None
    pending_with: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    @field_validator("for_others", "temporary_login", mode="before")
    @classmethod
    def none_is_false(cls, v):
        return bool(v)


class UAMAckOut(UAMRequestOut):
    """Acknowledgement response: the temporary password is shown once, to the initiator."""
    temporary_password: Optional[str] = None


# ---------- UAM bulk requests ----------

class UAMBulkLineIn(BaseModel):
    """One equipment line of a bulk request (everything that differs per equipment)."""
    template: str = Field(pattern="^(MANUFACTURING|QC|ERP)$")
    asset_code: str = Field(min_length=1, max_length=40)
    requested_role: str
    action: str = Field(pattern="^(CREATE|MODIFY|DEACTIVATE|ACTIVATE|UNLOCK|CHANGE_PASSWORD)$")
    it_executor_id: Optional[str] = Field(default=None, max_length=20)
    form_data: dict = Field(default_factory=dict)
    for_others: bool = False
    beneficiary_employee_id: Optional[str] = Field(default=None, max_length=40)
    beneficiary_name: Optional[str] = Field(default=None, max_length=120)
    beneficiary_email: Optional[str] = Field(default=None, max_length=160)
    beneficiary_department: Optional[str] = Field(default=None, max_length=80)
    temporary_login: bool = False
    temporary_days: Optional[int] = None


class UAMBulkCreate(BaseModel):
    """Several equipment requests raised together: one reviewer / QA, one e-signature.
    Each line carries its own template; the flow is always HOD -> QA -> IT."""
    plant: str = "P1"
    reason: str = Field(min_length=1, max_length=2000)
    reviewer_id: Optional[str] = None
    qa_approver_id: Optional[str] = None
    training_completed: Optional[str] = Field(default=None, pattern="^(YES|NA)$")
    training_remark: Optional[str] = Field(default=None, max_length=2000)
    training_attachment_id: Optional[int] = None
    auth_password: Optional[str] = Field(default=None, max_length=100)
    auth_reason: Optional[str] = Field(default=None, max_length=2000)
    lines: list[UAMBulkLineIn] = Field(min_length=2, max_length=25)


class UAMBulkOut(BaseModel):
    bulk_code: str
    employee_id: str
    employee_name: str
    employee_email: str
    template: str
    plant: str
    reason: str
    status: str
    reviewer_id: Optional[str] = None
    department_approver_id: Optional[str] = None
    qa_approver_id: Optional[str] = None
    rejection_reason: Optional[str] = None
    auth_reason: Optional[str] = None
    training_completed: Optional[str] = None
    training_remark: Optional[str] = None
    training_attachment_id: Optional[int] = None
    pending_stage: Optional[str] = None
    pending_with: Optional[str] = None
    line_count: int = 0
    lines: list[UAMRequestOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


# ---------- Asset Creation Workflow ----------

class AssetCreationRequestCreate(BaseModel):
    system_name: Optional[str] = None
    system_id: Optional[str] = None
    system_type: Optional[str] = None
    make: Optional[str] = None
    model_name: Optional[str] = None
    primary_function: Optional[str] = None
    application_name: Optional[str] = None
    gamp_category: Optional[str] = None
    department: Optional[str] = None
    location: Optional[str] = None
    usp_classification: Optional[str] = None
    db_server_name: Optional[str] = None
    computer_name: Optional[str] = None
    validation_summary_report_no: Optional[str] = None
    approval_date: Optional[date] = None
    change_control_no: Optional[str] = None
    reviewer_id: Optional[str] = None
    it_executor_id: Optional[str] = None
    qa_approver_id: Optional[str] = None
    plant: str = "P1"
    request_type: str = Field(default="CREATE", pattern="^(CREATE|RETIRE)$")
    equipment_code: Optional[str] = None
    form_data: dict = Field(default_factory=dict)


class AssetCreationAction(BaseModel):
    comment: Optional[str] = Field(default=None, max_length=2000)


class AssetCreationRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    request_code: str
    employee_id: str
    employee_name: str
    employee_email: str
    system_name: Optional[str] = None
    system_id: Optional[str] = None
    system_type: Optional[str] = None
    make: Optional[str] = None
    model_name: Optional[str] = None
    primary_function: Optional[str] = None
    application_name: Optional[str] = None
    gamp_category: Optional[str] = None
    department: Optional[str] = None
    location: Optional[str] = None
    usp_classification: Optional[str] = None
    db_server_name: Optional[str] = None
    computer_name: Optional[str] = None
    validation_summary_report_no: Optional[str] = None
    approval_date: Optional[date] = None
    change_control_no: Optional[str] = None
    reviewer_id: Optional[str] = None
    it_executor_id: Optional[str] = None
    qa_approver_id: Optional[str] = None
    plant: str
    request_type: Optional[str] = "CREATE"
    equipment_code: Optional[str] = None
    status: str
    rejection_reason: Optional[str] = None
    form_data: dict = Field(default_factory=dict)
    created_at: datetime
    updated_at: datetime

    @field_validator("form_data", mode="before")
    @classmethod
    def parse_form_data(cls, v):
        if isinstance(v, str):
            import json
            try:
                return json.loads(v)
            except Exception:
                return {}
        return v or {}


# ---------- Periodic Review ----------

class PeriodicReviewUpdate(BaseModel):
    last_review_date: date
    notes: Optional[str] = None


class PeriodicReviewOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    equipment_code: str
    equipment_name: str
    system_type: Optional[str] = None
    make: Optional[str] = None
    validation_status: Optional[str] = None
    validation_date: Optional[date] = None
    periodic_review_frequency: Optional[int] = None
    last_review_date: Optional[date] = None
    next_review_date: Optional[date] = None
    notes: Optional[str] = None
    updated_by: Optional[str] = None
    updated_at: Optional[datetime] = None


# ---------- Backup Schedule ----------

class BackupScheduleUpdate(BaseModel):
    last_backup_date: date
    notes: Optional[str] = None


class BackupScheduleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    equipment_code: str
    equipment_name: str
    system_type: Optional[str] = None
    make: Optional[str] = None
    last_backup_date: Optional[date] = None
    next_backup_date: Optional[date] = None
    frequency_days: Optional[int] = None
    notes: Optional[str] = None
    updated_by: Optional[str] = None
    updated_at: Optional[datetime] = None


# ---------- Preventive Maintenance ----------

class PMUpdate(BaseModel):
    last_pm_date: date
    notes: Optional[str] = None


class PMOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    equipment_code: str
    equipment_name: str
    system_type: Optional[str] = None
    computer_system_id: Optional[str] = None
    last_pm_date: Optional[date] = None
    next_pm_date: Optional[date] = None
    frequency_months: Optional[int] = None
    notes: Optional[str] = None
    updated_by: Optional[str] = None
    updated_at: Optional[datetime] = None


# ---------- Password Vault ----------

class VaultEntryCreate(BaseModel):
    equipment_code: str
    equipment_name: str
    password: str = Field(min_length=1, max_length=200)
    created_date: date
    expiry_days: Optional[int] = None


class VaultEntryUpdate(BaseModel):
    password: str = Field(min_length=1, max_length=200)
    expiry_days: Optional[int] = None


class VaultEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_employee_id: str
    equipment_code: str
    equipment_name: str
    password: str = ""  # never filled: revealed only through /reveal with an authenticator code
    created_date: date
    expiry_days: Optional[int] = None
    expiry_date: Optional[date] = None
    updated_at: datetime
    expiry_flag: Optional[str] = None  # e.g. 'expired' | 'expiring_in_3d'


# ---------- Dashboard ----------

class DashboardSummary(BaseModel):
    total_equipment: int
    active_equipment: int
    pending_hod: int
    pending_qa: int
    approved_requests: int
    it_pending: int
    recent_requests: list[RequestOut]
    # User-specific
    user_total_requests: int = 0
    user_uam_requests: int = 0
    user_equipment_count: int = 0
    user_pending_actions: int = 0
    validation_alerts: int = 0
    recent_uam_requests: list[UAMRequestOut] = Field(default_factory=list)
    equipment_accessed: int = 0
    pending_review_requests: list[UAMRequestOut] = Field(default_factory=list)
    pending_bulk_requests: list["UAMBulkOut"] = Field(default_factory=list)


# ---------- Bulk Deactivation ----------

class BulkDeactivateRequest(BaseModel):
    employee_id: str
    it_executor_id: str
    reason: str = Field(min_length=1, max_length=2000)
