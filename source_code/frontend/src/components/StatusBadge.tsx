import { Badge } from "./ui/Badge";
import type { RequestStatus } from "../types";

const config: Record<string, { label: string; tone: "amber" | "blue" | "purple" | "green" | "red" | "slate" }> = {
  // Legacy access requests
  PENDING_HOD: { label: "Pending HOD", tone: "amber" },
  PENDING_QA: { label: "Pending QA", tone: "blue" },
  IT_PENDING: { label: "IT Provisioning", tone: "purple" },
  PENDING_USER_ACK: { label: "User Acknowledgement", tone: "amber" },
  IT_COMPLETED: { label: "Access Granted", tone: "green" },
  REJECTED: { label: "Rejected", tone: "red" },
  // Requests (UAM)
  DRAFT: { label: "Draft", tone: "slate" },
  PENDING_REVIEW: { label: "Pending review", tone: "amber" },
  PENDING_DEPARTMENT_APPROVAL: { label: "Department approval", tone: "amber" },
  PENDING_QA_APPROVAL: { label: "QA approval", tone: "purple" },
  PENDING_EXECUTION: { label: "Pending execution", tone: "blue" },
  PENDING_INITIATOR_ACK: { label: "Awaiting acknowledgement", tone: "blue" },
  CORRECTION_REQUIRED: { label: "Correction required", tone: "amber" },
  SUSPENDED: { label: "Suspended", tone: "amber" },
  IN_EXECUTION: { label: "With IT (in execution)", tone: "blue" },
  CANCELLED: { label: "Cancelled", tone: "slate" },
  COMPLETED: { label: "Completed", tone: "green" },
  // Asset requests
  CREATED: { label: "Pending review", tone: "blue" },
  UNDER_REVIEW: { label: "Under review", tone: "amber" },
  UNDER_IT_REVIEW: { label: "IT review", tone: "purple" },
  UNDER_APPROVAL: { label: "QA approval", tone: "purple" },
  APPROVED: { label: "Approved", tone: "green" },
  // Validation
  validated: { label: "Validated", tone: "green" },
  under_validation: { label: "Under validation", tone: "amber" },
};

export function StatusBadge({ status }: { status: RequestStatus | string }) {
  const { label, tone } = config[status] ?? { label: status, tone: "slate" as const };
  return <Badge tone={tone}>{label}</Badge>;
}

export function statusLabel(status: string) {
  return config[status]?.label ?? status;
}
