export type Role = "EMPLOYEE" | "HOD" | "QA" | "ADMIN" | "IT" | "INVENTORY_REQUESTOR";

export type ApproverType = "HOD" | "QA";

export type RequestStatus =
  | "PENDING_HOD"
  | "PENDING_QA"
  | "IT_PENDING"
  | "PENDING_USER_ACK"
  | "IT_COMPLETED"
  | "REJECTED";

export interface User {
  employee_id: string;
  name: string;
  email: string;
  department: string;
  plant: string;
  plants: string[];
  role: Role;
  active: boolean;
  action_pin: string;
  locked?: boolean;
  auth_source?: string | null;
  selected_plant?: string | null;
  password_expired?: boolean;
  /** Google Authenticator set up for the password vault */
  totp_enabled?: boolean;
  /** Modules the role may open / modules opened in this session (chosen at login) */
  allowed_modules?: ModuleCode[];
  selected_modules?: ModuleCode[];
  /** Permission keys granted to the role (Role Management), e.g. "gxp_it.periodic_review.edit" */
  permissions?: string[];
}

export interface PermissionNode { key: string; label: string; requires?: string; children?: PermissionNode[] }
export interface RoleColumn { code: Role; label: string; locked: boolean; users: number }
export interface PermissionGrid { catalog: PermissionNode[]; roles: RoleColumn[]; grants: Record<string, string[]> }
/** A user in the Role Management user list; `changes` = permissions set differently from the role */
export interface UserAccessRow { employee_id: string; name: string; role: Role; role_label: string; department: string; active: boolean; changes: number }
/** One user's access: role default, their own additions / removals and the result */
export interface UserPermissionView extends Omit<UserAccessRow, "changes"> {
  plant: string; locked: boolean; role_permissions: string[]; added: string[]; removed: string[]; permissions: string[];
}

export type ModuleCode = "user_requests" | "folder_requests" | "master" | "gxp_it" | "reports";
export interface LoginModule { code: ModuleCode; label: string }

export interface Equipment {
  equipment_code: string;
  name: string;
  type: string;
  location: string;
  plant: string;
  allowed_roles: string[];
  validation_date: string | null;
  active: boolean;
  created_at: string;
  created_by: string;
  // Extended computerized system fields
  system_id?: string | null;
  system_type?: string | null;
  make?: string | null;
  model_name?: string | null;
  application_name?: string | null;
  gamp_category?: string | null;
  usp_classification?: string | null;
  validation_status?: string | null;
  initial_validation_date?: string | null;
  latest_validation_date?: string | null;
  periodic_review_frequency?: number | null;
  backup_include?: boolean;
  computer_system_id?: string | null;
  remarks?: string | null;
  instrument_ids?: string | null;
  hostname?: string | null;
  ip_address?: string | null;
}

export interface Approver {
  approver_code: string;
  name: string;
  type: ApproverType;
  department: string;
  email: string;
  active: boolean;
  created_at: string;
}

export interface AccessRequest {
  request_code: string;
  employee_id: string;
  employee_name: string;
  employee_email: string;
  employee_department: string;
  equipment_code: string;
  equipment_name: string;
  requested_role: string;
  hod_id: string;
  hod_name: string;
  hod_email: string;
  qa_id: string;
  qa_name: string;
  qa_email: string;
  reason: string;
  status: RequestStatus;
  rejection_reason: string | null;
  rejected_stage: "HOD" | "QA" | null;
  user_login_id?: string | null;
  temporary_password?: string | null;
  it_submitted_at?: string | null;
  user_acknowledged?: boolean;
  acknowledged_at?: string | null;
  acknowledged_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface EquipmentUser {
  employee_id: string;
  user_name: string;
  department: string;
  user_id: string;
  role: string;
  access_granted_by: string;
  granted_date: string;
  request_code: string;
  status: string;
}

/** Equipment on which a user's ID exists (from completed requests). */
export interface UserAccess {
  employee_id: string;
  user_name: string;
  department: string | null;
  equipment_code: string;
  equipment_name: string;
  equipment_active?: boolean;
  role: string;
  user_id: string;
  request_code: string;
  last_request?: string;
  granted_by: string;
  granted_date: string;
  status: "Active" | "Inactive";
}

export interface AuditLog {
  request_code: string | null;
  user_employee_id: string;
  user_name: string;
  action: string;
  description: string;
  timestamp: string;
  entity?: string | null;
  field_name?: string | null;
  old_value?: string | null;
  new_value?: string | null;
  plant?: string | null;
}

export interface Notification {
  request_code: string;
  recipient_name: string;
  recipient_email: string;
  subject: string;
  body: string;
  type: string;
  status: string;
  created_at: string;
}

export interface DashboardSummary {
  total_equipment: number;
  active_equipment: number;
  pending_hod: number;
  pending_qa: number;
  approved_requests: number;
  it_pending: number;
  recent_requests: AccessRequest[];
  user_total_requests: number;
  user_uam_requests: number;
  user_equipment_count: number;
  user_pending_actions: number;
  validation_alerts: number;
  recent_uam_requests: UAMRequest[];
  /** D-02 "No. of Equipment Accessed": distinct active equipment with active access */
  equipment_accessed: number;
  /** D-03: requests still pending, role-scoped (Admin: plant; others: waiting on me / raised by me) */
  pending_review_requests: UAMRequest[];
  pending_bulk_requests?: UAMBulkRequest[];
}

export type UAMTemplate = "MANUFACTURING" | "QC" | "ERP" | "FOLDER_PROJECT" | "MIXED";
export type UAMAssetType = "EQUIPMENT" | "SOFTWARE" | "FOLDER";
export type UAMAction = "CREATE" | "MODIFY" | "DEACTIVATE" | "ACTIVATE" | "UNLOCK" | "CHANGE_PASSWORD";
export type UAMStatus = "PENDING_REVIEW" | "PENDING_DEPARTMENT_APPROVAL" | "PENDING_QA_APPROVAL" | "PENDING_EXECUTION" | "PENDING_INITIATOR_ACK" | "CORRECTION_REQUIRED" | "SUSPENDED" | "CANCELLED" | "COMPLETED" | "REJECTED" | "IN_EXECUTION";

export interface UAMRequest {
  request_code: string;
  employee_id: string;
  employee_name: string;
  employee_email: string;
  template: UAMTemplate;
  asset_type: UAMAssetType;
  asset_code: string;
  requested_role: string;
  action: UAMAction;
  plant: string;
  reason: string;
  status: UAMStatus;
  form_data: Record<string, unknown>;
  reviewer_id: string | null;
  department_approver_id: string | null;
  qa_approver_id: string | null;
  it_executor_id: string | null;
  rejection_reason: string | null;
  auth_reason?: string | null;
  for_others?: boolean;
  beneficiary_employee_id?: string | null;
  beneficiary_name?: string | null;
  beneficiary_email?: string | null;
  beneficiary_department?: string | null;
  training_completed?: "YES" | "NA" | null;
  training_remark?: string | null;
  training_attachment_id?: number | null;
  temporary_login?: boolean;
  temporary_days?: number | null;
  access_expires_on?: string | null;
  auto_deactivation_code?: string | null;
  /** A temporary password is waiting to be shown at acknowledgement (never the value). */
  has_temp_password?: boolean;
  /** Stage the request waits on ("Reviewer", "QA approver", "IT executor", ...) and that person's employee ID */
  pending_stage?: string | null;
  pending_with?: string | null;
  /** Bulk request line: shared bulk ID (request_code is "<bulk_code>.<line_no>") */
  bulk_id?: number | null;
  bulk_code?: string | null;
  line_no?: number | null;
  created_at: string;
  updated_at: string;
}

/** Several equipment requests raised together: one reviewer / QA decision for all lines. */
export interface UAMBulkRequest {
  bulk_code: string;
  employee_id: string;
  employee_name: string;
  employee_email: string;
  template: UAMTemplate;
  plant: string;
  reason: string;
  status: UAMStatus;
  reviewer_id: string | null;
  department_approver_id: string | null;
  qa_approver_id: string | null;
  rejection_reason: string | null;
  auth_reason?: string | null;
  training_completed?: "YES" | "NA" | null;
  training_remark?: string | null;
  training_attachment_id?: number | null;
  pending_stage?: string | null;
  pending_with?: string | null;
  line_count: number;
  lines: UAMRequest[];
  created_at: string;
  updated_at: string;
}

/** Acknowledgement response: the temporary password, shown once. */
export interface UAMAck extends UAMRequest { temporary_password?: string | null }

export interface EquipmentHolder { employee_id: string; name: string; department?: string | null; user_id: string; role: string; status: "Active" | "Inactive" }

/** Active / Inactive user report (Reports module) */
export interface EquipmentUserReportSection {
  equipment: {
    equipment_code: string; name: string; plant: string; location?: string | null; system_type?: string | null;
    system_id?: string | null; computer_system_id?: string | null; application_name?: string | null;
    make?: string | null; model_name?: string | null; hostname?: string | null; ip_address?: string | null; active: boolean;
  };
  users: Array<{ sr_no: number; full_name: string; employee_id: string; user_id: string; role: string; status: "Active" | "Inactive" }>;
  active_count: number;
  inactive_count: number;
}
export interface EquipmentUserReport { plant: string; status: "active" | "inactive" | "all"; sections: EquipmentUserReportSection[] }

export interface AttachmentInfo { id: number; filename: string; size: number; content_type: string }

interface ScheduleHistoryBase {
  id: number;
  equipment_code: string;
  frequency_months?: number | null;
  notes?: string | null;
  due_date?: string | null;
  overdue?: boolean;
  breakdown_details?: string | null;
  deviation_no?: string | null;
  attachment_id?: number | null;
  performed_by: string;
  performed_at?: string | null;
}
export interface PMHistory extends ScheduleHistoryBase { pm_date: string }
export interface ReviewHistory extends ScheduleHistoryBase { review_date: string; next_due_date?: string | null }

export interface UAMSelectorUser { id: string; name: string; department?: string }
export interface UAMSelectors {
  reviewers: UAMSelectorUser[];
  department_approvers: UAMSelectorUser[];
  qa_approvers: UAMSelectorUser[];
  it_executors: UAMSelectorUser[];
}
export interface UAMEquipmentOption {
  equipment_code: string;
  name: string;
  type: string;
  system_type?: string | null;
  department: string;
  allowed_roles: string[];
  has_user_id: boolean;
  /** The signed-in user's own account on this equipment */
  my_status: "none" | "active" | "inactive";
  active_holders: number;
  inactive_holders: number;
  computer_system_id?: string | null;
  hostname?: string | null;
  ip_address?: string | null;
}

export interface Plant { code: string; name: string; active: boolean; }

// Asset Creation Workflow
export type AssetCreationStatus =
  | "CREATED"
  | "UNDER_REVIEW"
  | "CORRECTION_REQUIRED"
  | "UNDER_IT_REVIEW"
  | "UNDER_APPROVAL"
  | "APPROVED"
  | "CANCELLED"
  | "REJECTED";

export interface AssetCreationRequest {
  id: number;
  request_code: string;
  employee_id: string;
  employee_name: string;
  employee_email: string;
  system_name?: string | null;
  system_id?: string | null;
  system_type?: string | null;
  make?: string | null;
  model_name?: string | null;
  primary_function?: string | null;
  application_name?: string | null;
  gamp_category?: string | null;
  department?: string | null;
  location?: string | null;
  usp_classification?: string | null;
  db_server_name?: string | null;
  computer_name?: string | null;
  validation_summary_report_no?: string | null;
  approval_date?: string | null;
  change_control_no?: string | null;
  reviewer_id?: string | null;
  it_executor_id?: string | null;
  qa_approver_id?: string | null;
  plant: string;
  request_type?: "CREATE" | "RETIRE" | null;
  equipment_code?: string | null;
  status: AssetCreationStatus;
  rejection_reason?: string | null;
  form_data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// Operational schedule modules
export interface PeriodicReviewRow {
  [key: string]: unknown;
  equipment_code: string;
  active?: boolean;
  equipment_name: string;
  system_type?: string | null;
  make?: string | null;
  validation_status?: string | null;
  validation_date?: string | null;
  periodic_review_frequency?: number | null;
  last_review_date?: string | null;
  next_review_date?: string | null;
  notes?: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
}

export interface BackupScheduleRow {
  [key: string]: unknown;
  equipment_code: string;
  active?: boolean;
  equipment_name: string;
  system_type?: string | null;
  make?: string | null;
  last_backup_date?: string | null;
  next_backup_date?: string | null;
  frequency_days?: number | null;
  frequency_hours?: number | null;
  notes?: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
}

export interface PMRow {
  equipment_code: string;
  active?: boolean;
  source?: "equipment" | "additional";
  additional_id?: number;
  system_id?: string | null;
  department?: string | null;
  plant?: string | null;
  equipment_name: string;
  system_type?: string | null;
  computer_system_id?: string | null;
  last_pm_date?: string | null;
  next_pm_date?: string | null;
  frequency_months?: number | null;
  notes?: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
}

// Password Vault
export interface VaultEntry {
  id: number;
  owner_employee_id: string;
  equipment_code: string;
  equipment_name: string;
  password: string;
  created_date: string;
  expiry_days?: number | null;
  expiry_date?: string | null;
  updated_at: string;
  expiry_flag?: string | null;
}

// Validation alerts
export interface ValidationAlert {
  equipment_code: string;
  name: string;
  system_type?: string | null;
  validation_status: string;
  days_pending: number;
  created_at: string;
}
