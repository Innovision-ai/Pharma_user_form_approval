import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api, type ESign } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { formatDateTime } from "../lib/format";
import type { AuditLog, UAMBulkRequest, UAMRequest } from "../types";
import { Card, CardBody, CardHeader, CardTitle } from "../components/ui/Card";
import { StatusBadge, statusLabel } from "../components/StatusBadge";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { DataTable } from "../components/ui/DataTable";
import { Field, FieldLabel, Select, Textarea } from "../components/ui/Input";
import { CredentialsDialog } from "../components/ui/CredentialsDialog";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { Modal } from "../components/ui/Modal";
import { useToast } from "../components/ui/Toast";
import { ACTION_LABELS, TEMPLATE_LABELS } from "../components/requests/RequestForm";
import type { UAMSelectors } from "../types";

type SignedAction = "approve" | "correction" | "reject" | "resubmit";
type BulkStage = "reviewer" | "qa_approver";

const SIGN_TITLES: Record<SignedAction, string> = {
  approve: "E-signature: approve all equipment",
  correction: "E-signature: send all back for correction",
  reject: "E-signature: reject all equipment",
  resubmit: "E-signature: resubmit bulk request",
};
const DONE: Record<SignedAction, string> = {
  approve: "Bulk request approved.",
  correction: "Bulk request sent back for correction.",
  reject: "Bulk request rejected.",
  resubmit: "Bulk request resubmitted.",
};
const APPROVAL_STAGES = ["PENDING_REVIEW", "PENDING_DEPARTMENT_APPROVAL", "PENDING_QA_APPROVAL"];
const CLOSED = ["COMPLETED", "REJECTED", "CANCELLED"];
const STAGE_NAMES: Record<string, string> = {
  PENDING_REVIEW: "reviewer",
  PENDING_DEPARTMENT_APPROVAL: "department approver",
  PENDING_QA_APPROVAL: "QA approver",
  CORRECTION_REQUIRED: "initiator correction",
};
const STAGE_LABELS: Record<BulkStage, string> = {
  reviewer: "Reviewer", qa_approver: "QA approver",
};
const SELECTOR_LIST: Record<BulkStage, keyof UAMSelectors> = {
  reviewer: "reviewers", qa_approver: "qa_approvers",
};

function assignee(b: UAMBulkRequest): string | null {
  switch (b.status) {
    case "PENDING_REVIEW": return b.reviewer_id;
    case "PENDING_DEPARTMENT_APPROVAL": return b.department_approver_id;
    case "PENDING_QA_APPROVAL": return b.qa_approver_id;
    case "CORRECTION_REQUIRED": return b.employee_id;
    default: return null;
  }
}

function reassignable(b: UAMBulkRequest): BulkStage[] {
  const s = b.status;
  const out: BulkStage[] = [];
  if (s === "PENDING_REVIEW") out.push("reviewer");
  if (["PENDING_REVIEW", "PENDING_DEPARTMENT_APPROVAL", "PENDING_QA_APPROVAL"].includes(s)) out.push("qa_approver");
  return out;
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="text-sm font-semibold text-slate-800">{value || "—"}</p>
    </div>
  );
}

/**
 * A bulk request: several equipment raised together. While it is approved the
 * reviewer and QA see one table and make ONE decision for all of it. After QA
 * every line becomes its own request (<bulk>.1, <bulk>.2 ...) with its own IT executor.
 */
export function UAMBulkDetailPage() {
  const { code } = useParams<{ code: string }>();
  const location = useLocation();
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const [bulk, setBulk] = useState<UAMBulkRequest | null>(null);
  const [history, setHistory] = useState<AuditLog[]>([]);
  const [comment, setComment] = useState("");
  const [signing, setSigning] = useState<SignedAction | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reassignStage, setReassignStage] = useState<BulkStage | null>(null);

  const load = useCallback(() => {
    if (!code) return;
    api.getUAMBulk(code).then(setBulk).catch((e) => showToast(e instanceof Error ? e.message : "Failed to load", "error"));
    api.listAudit({ request_code: code }).then(setHistory).catch(() => setHistory([]));
  }, [code, showToast]);
  useEffect(load, [load]);

  if (!bulk) return <p className="text-sm text-slate-500">Loading bulk request...</p>;

  const uid = currentUser?.employee_id;
  const s = bulk.status;
  const backTo = (location.state as { from?: string } | null)?.from ?? "/uam/requests";
  const who = assignee(bulk);
  const isMyStage = who === uid && (APPROVAL_STAGES.includes(s) || s === "CORRECTION_REQUIRED");
  const isInitiator = bulk.employee_id === uid;
  const canCancel = (APPROVAL_STAGES.includes(s) || s === "CORRECTION_REQUIRED") && (isInitiator || currentUser?.role === "ADMIN");
  const stages = canCancel ? reassignable(bulk) : [];
  const released = s === "IN_EXECUTION" || s === "COMPLETED";

  const openSign = (a: SignedAction) => {
    if (a === "correction" && !comment.trim()) return showToast("A comment is required to send back for correction.", "error");
    setSigning(a);
  };

  const doSigned = async ({ password, reason }: { password: string; reason: string }) => {
    if (!signing) return;
    const sig: ESign = { auth_password: password, auth_reason: reason };
    const c = comment.trim() || undefined;
    const calls: Record<SignedAction, () => Promise<UAMBulkRequest>> = {
      approve: () => api.approveUAMBulk(bulk.bulk_code, sig, c),
      correction: () => api.correctUAMBulk(bulk.bulk_code, sig, comment.trim()),
      reject: () => api.rejectUAMBulk(bulk.bulk_code, sig, c),
      resubmit: () => api.resubmitUAMBulk(bulk.bulk_code, sig, c),
    };
    await calls[signing]();
    showToast(DONE[signing]);
    setSigning(null); setComment("");
    load();
  };

  const doCancel = async () => {
    setBusy(true);
    try {
      await api.cancelUAMBulk(bulk.bulk_code, comment.trim() || undefined);
      showToast("Bulk request cancelled.");
      setConfirmCancel(false); setComment(""); load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Action failed", "error");
    } finally { setBusy(false); }
  };

  const linkState = { from: location.pathname };
  const lineColumns = [
    { header: "#", render: (l: UAMRequest) => <span className="font-semibold text-slate-700">{l.line_no}</span> },
    {
      header: "Equipment / software",
      render: (l: UAMRequest) => {
        const name = l.form_data?.asset_name as string | undefined;
        return <span>{name ? `${l.asset_code} · ${name}` : l.asset_code}</span>;
      },
    },
    { header: "Template", render: (l: UAMRequest) => TEMPLATE_LABELS[l.template] ?? l.template },
    { header: "Action", render: (l: UAMRequest) => ACTION_LABELS[l.action] ?? l.action },
    { header: "Role", render: (l: UAMRequest) => l.requested_role },
    {
      header: "For",
      render: (l: UAMRequest) => (l.for_others
        ? <span className="text-sm">{l.beneficiary_name} <span className="text-xs text-slate-400">({l.beneficiary_employee_id})</span></span>
        : <span className="text-slate-400">Self</span>),
    },
    {
      header: "Temporary login",
      render: (l: UAMRequest) => (l.temporary_login ? `${l.temporary_days} days` : <span className="text-slate-400">—</span>),
    },
    { header: "IT executor", render: (l: UAMRequest) => l.it_executor_id ?? "Any IT executor" },
    ...(released ? [
      {
        header: "Request no.",
        render: (l: UAMRequest) => (
          <Link state={linkState} className="font-semibold text-brand-600 hover:text-brand-700" to={`/uam/requests/${l.request_code}`}>{l.request_code}</Link>
        ),
      },
      { header: "Status", render: (l: UAMRequest) => <StatusBadge status={l.status} /> },
    ] : []),
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to={backTo} className="text-sm font-medium text-brand-600 hover:underline">&larr; Back to list</Link>
          <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Bulk request</p>
          <h1 className="text-xl font-bold text-slate-900" data-testid="bulk-code">{bulk.bulk_code}</h1>
        </div>
        <div className="flex flex-col items-end gap-1">
          <StatusBadge status={s} />
          {bulk.pending_stage && (
            <span className="text-xs text-slate-500" data-testid="pending-with">
              Pending with {bulk.pending_stage}{bulk.pending_with ? ` · ${bulk.pending_with}` : ""}
            </span>
          )}
        </div>
      </div>

      {bulk.rejection_reason && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="font-semibold">{s === "REJECTED" ? "Rejection reason: " : "Correction required: "}</span>
          {bulk.rejection_reason}
        </div>
      )}
      {released && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
          Approved. Each equipment is now its own request ({bulk.bulk_code}.1, {bulk.bulk_code}.2 ...) handled by its own IT executor.
        </div>
      )}

      <Card>
        <CardHeader><CardTitle>Bulk summary</CardTitle></CardHeader>
        <CardBody>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Info label="Template" value={bulk.template === "MIXED" ? "Mixed (see each equipment)" : TEMPLATE_LABELS[bulk.template] ?? bulk.template} />
            <Info label="Plant" value={bulk.plant} />
            <Info label="Equipment in this request" value={String(bulk.line_count)} />
            <Info label="Initiator" value={`${bulk.employee_name} (${bulk.employee_id})`} />
            <Info label="Reviewer" value={bulk.reviewer_id} />
            <Info label="QA approver" value={bulk.qa_approver_id} />
            <Info label="Created" value={formatDateTime(bulk.created_at)} />
            {bulk.auth_reason && <Info label="Last e-signature reason" value={bulk.auth_reason} />}
          </div>
          <div className="mt-4">
            <p className="text-xs font-medium text-slate-500">Reason</p>
            <p className="text-sm text-slate-800">{bulk.reason}</p>
          </div>
          {bulk.training_completed && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm">
              <span className="text-slate-600">All required trainings completed:</span>
              <Badge tone={bulk.training_completed === "YES" ? "green" : "amber"}>{bulk.training_completed === "YES" ? "Yes" : "NA"}</Badge>
              {bulk.training_remark && <span className="text-slate-700">— {bulk.training_remark}</span>}
              {bulk.training_attachment_id != null && (
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  onClick={() => api.downloadAttachment(bulk.training_attachment_id as number, "training-record")
                    .catch((e) => showToast(e instanceof Error ? e.message : "Download failed", "error"))}
                >
                  Download training record
                </Button>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader><CardTitle>Equipment requested ({bulk.line_count})</CardTitle></CardHeader>
        <div data-testid="bulk-lines">
          <DataTable rows={bulk.lines} rowKey={(l) => String(l.line_no)} maxHeight="none" emptyMessage="No equipment." columns={lineColumns} />
        </div>
      </Card>

      {isMyStage ? (
        <Card>
          <CardHeader><CardTitle>Workflow action</CardTitle></CardHeader>
          <CardBody className="space-y-4">
            <p className="text-sm text-slate-600">
              {s === "CORRECTION_REQUIRED"
                ? "Correct the request as asked and resubmit it. All equipment goes back to the reviewer together."
                : "Your decision applies to all equipment in this request. It moves on together, or is rejected / sent back together."}
            </p>
            <Field>
              <FieldLabel>Comment{APPROVAL_STAGES.includes(s) ? " (required to send back)" : ""}</FieldLabel>
              <Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a note for this step..." />
            </Field>
            <div className="flex flex-wrap justify-end gap-2">
              {APPROVAL_STAGES.includes(s) && (
                <>
                  <Button variant="secondary" onClick={() => openSign("correction")}>Send back all for correction</Button>
                  <Button variant="danger" onClick={() => openSign("reject")}>Reject all</Button>
                  <Button onClick={() => openSign("approve")}>Approve all</Button>
                </>
              )}
              {s === "CORRECTION_REQUIRED" && <Button onClick={() => openSign("resubmit")}>Resubmit</Button>}
              {canCancel && <Button variant="danger" onClick={() => setConfirmCancel(true)}>Cancel request</Button>}
            </div>
          </CardBody>
        </Card>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          <span>
            {CLOSED.includes(s)
              ? `This bulk request is closed (${statusLabel(s)}).`
              : released
                ? "Approved. Track each equipment on its own request above."
                : `Waiting on ${STAGE_NAMES[s] ?? s}${who ? ` (${who})` : ""}. Only the assigned user can act on this step.`}
          </span>
          {canCancel && <Button variant="danger" size="sm" onClick={() => setConfirmCancel(true)}>Cancel request</Button>}
        </div>
      )}

      {stages.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Assigned users</CardTitle></CardHeader>
          <CardBody>
            <p className="mb-3 text-sm text-slate-600">If an assigned user is absent you can hand the step to someone else. It applies to the whole bulk and is recorded in the audit trail. IT executors are changed on each individual request.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {stages.map((st) => (
                <div key={st} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500">{STAGE_LABELS[st]}</p>
                    <p className="text-sm font-semibold text-slate-800">
                      {(st === "reviewer" ? bulk.reviewer_id : bulk.qa_approver_id) ?? "Not assigned"}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => setReassignStage(st)}>Change assigned user</Button>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>History</CardTitle></CardHeader>
        <CardBody>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500">No history recorded.</p>
          ) : (
            <ol className="space-y-3">
              {history.map((h, i) => (
                <li key={`${h.timestamp}-${i}`} className="border-l-2 border-brand-200 pl-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono">{formatDateTime(h.timestamp)}</span>
                    <span>·</span>
                    <span className="font-semibold text-slate-700">{h.user_name} ({h.user_employee_id})</span>
                    <Badge tone="blue">{h.action}</Badge>
                    {h.new_value && <span>{h.old_value ? `${statusLabel(h.old_value)} → ` : ""}{statusLabel(h.new_value)}</span>}
                  </div>
                  <p className="mt-1 text-sm text-slate-700">{h.description}</p>
                </li>
              ))}
            </ol>
          )}
        </CardBody>
      </Card>

      <CredentialsDialog
        open={signing !== null}
        title={signing ? SIGN_TITLES[signing] : ""}
        description="Enter your password and a reason to sign this step. It applies to every equipment in this request."
        requireReason
        confirmLabel="Sign"
        onConfirm={doSigned}
        onClose={() => setSigning(null)}
      />
      <BulkReassignDialog
        bulk={bulk}
        stage={reassignStage}
        onClose={() => setReassignStage(null)}
        onDone={() => { setReassignStage(null); showToast("Assigned user changed."); load(); }}
      />
      <ConfirmDialog
        open={confirmCancel}
        title="Cancel bulk request?"
        message="All equipment in this request is cancelled together. This cannot be undone."
        confirmLabel="Yes, cancel"
        danger
        busy={busy}
        onConfirm={doCancel}
        onCancel={() => setConfirmCancel(false)}
      />
    </div>
  );
}

/** Proxy user for a bulk: replace the reviewer / department / QA approver of the whole bulk. */
function BulkReassignDialog({
  bulk, stage, onClose, onDone,
}: { bulk: UAMBulkRequest; stage: BulkStage | null; onClose: () => void; onDone: () => void }) {
  const [selectors, setSelectors] = useState<UAMSelectors | null>(null);
  const [newUser, setNewUser] = useState("");
  const [signOpen, setSignOpen] = useState(false);

  useEffect(() => {
    if (!stage) return;
    setNewUser("");
    api.getUAMSelectors().then(setSelectors).catch(() => setSelectors(null));
  }, [stage]);

  if (!stage) return null;
  const current = stage === "reviewer" ? bulk.reviewer_id : bulk.qa_approver_id;
  const candidates = (selectors?.[SELECTOR_LIST[stage]] ?? []).filter((u) => u.id !== current && u.id !== bulk.employee_id);

  const sign = async ({ password, reason }: { password: string; reason: string }) => {
    await api.reassignUAMBulk(bulk.bulk_code, stage, newUser, { auth_password: password, auth_reason: reason });
    setSignOpen(false);
    onDone();
  };

  return (
    <>
      <Modal
        open={!signOpen}
        title={`Change ${STAGE_LABELS[stage].toLowerCase()}`}
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button onClick={() => setSignOpen(true)} disabled={!newUser}>Continue</Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Currently assigned: <span className="font-semibold text-slate-800">{current ?? "nobody"}</span>.
            The new user decides on the whole bulk request.
          </p>
          <Field>
            <FieldLabel>New {STAGE_LABELS[stage].toLowerCase()} *</FieldLabel>
            <Select aria-label="New assignee" value={newUser} onChange={(e) => setNewUser(e.target.value)}>
              <option value="">{candidates.length ? "Select user" : "No other eligible users"}</option>
              {candidates.map((u) => (
                <option key={u.id} value={u.id}>{u.name} ({u.id}){u.department ? ` · ${u.department}` : ""}</option>
              ))}
            </Select>
          </Field>
        </div>
      </Modal>
      <CredentialsDialog
        open={signOpen}
        title={`E-signature: change ${STAGE_LABELS[stage].toLowerCase()}`}
        description={`Reassign from ${current ?? "unassigned"} to ${newUser}. Give the reason (e.g. user absent).`}
        requireReason
        confirmLabel="Sign & reassign"
        onConfirm={sign}
        onClose={() => setSignOpen(false)}
      />
    </>
  );
}
