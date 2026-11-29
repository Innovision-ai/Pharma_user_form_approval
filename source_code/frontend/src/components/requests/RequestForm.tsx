import { FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Plus, User, Users } from "lucide-react";
import { api } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { cn } from "../../lib/cn";
import type { UAMBulkRequest, UAMEquipmentOption, UAMRequest, UAMSelectors, UserAccess } from "../../types";
import { Button } from "../ui/Button";
import { Card, CardBody, CardHeader, CardTitle } from "../ui/Card";
import { Field, FieldLabel, Select, Textarea } from "../ui/Input";
import { CredentialsDialog } from "../ui/CredentialsDialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useToast } from "../ui/Toast";
import { StatusBadge, statusLabel } from "../StatusBadge";
import { TrainingSection, EMPTY_TRAINING, trainingError, type TrainingValue } from "./TrainingSection";
import { ACTION_LABELS, RequestLine, type LineValue } from "./RequestLine";

export { ACTION_LABELS };

export const TEMPLATE_LABELS: Record<string, string> = {
  MANUFACTURING: "Manufacturing",
  QC: "QC",
  ERP: "ERP",
  FOLDER_PROJECT: "Folder / Project",
  MIXED: "Mixed",
};

const DEFAULT_TEMPLATES = [
  { code: "MANUFACTURING", asset_types: ["EQUIPMENT"], requires_qa: true },
  { code: "QC", asset_types: ["SOFTWARE"], requires_qa: false },
  { code: "ERP", asset_types: ["SOFTWARE"], requires_qa: false },
  { code: "FOLDER_PROJECT", asset_types: ["FOLDER"], requires_qa: false },
];
/** Most equipment lines one bulk request can hold (mirrors the backend). */
const MAX_LINES = 25;

export type RequestKind = "user" | "folder";
export type RequestTab = "self" | "others";

interface RequestFormProps {
  kind: RequestKind;
  initialTab?: RequestTab;
  /** Where "Back to list" / Cancel go */
  onCancel: () => void;
  /** Called after a successful submit (e.g. to reload the list) */
  onSubmitted?: (req: UAMRequest | UAMBulkRequest) => void;
}

const newLineId = () => Math.random().toString(36).slice(2, 9);
const emptyLine = (id: string): LineValue => ({
  id, template: "", action: "", assetCode: "", assetLabel: "", folderPath: "", role: "", roleLabel: "", temporary: false, temporaryDays: 10,
  executor: "", who: {}, forWho: "", holderKey: "", error: "Select the action first.", dirty: false,
});

/**
 * One request form for User and Folder / Project requests (Q-02..Q-06):
 * Self / Others tabs, Action first, equipment and people filtered by the
 * action, a review step, e-signature, and a confirmation panel after submit.
 *
 * User requests can hold several equipment lines ("+ Add another equipment"):
 * they are submitted as one bulk request that the reviewer and QA decide on as a
 * whole. A single line is an ordinary request.
 */
export function RequestForm({ kind, initialTab = "self", onCancel, onSubmitted }: RequestFormProps) {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const plant = currentUser?.selected_plant ?? currentUser?.plant ?? "P1";
  const isFolderKind = kind === "folder";

  const [tab, setTab] = useState<RequestTab>(initialTab);
  const [pendingTab, setPendingTab] = useState<RequestTab | null>(null);
  const forOthers = tab === "others";

  // Lookups
  const [templates, setTemplates] = useState(DEFAULT_TEMPLATES);
  const [folderPermissions, setFolderPermissions] = useState<string[]>(["Read", "Write", "Modify", "Full Control"]);
  const [tempDays, setTempDays] = useState<number[]>([10, 15]);
  const [options, setOptions] = useState<UAMEquipmentOption[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [selectors, setSelectors] = useState<UAMSelectors | null>(null);
  const [myAccess, setMyAccess] = useState<UserAccess[]>([]);

  // Shared by every line of the request. The flow is always User -> HOD -> QA -> IT.
  const defaultTemplate = isFolderKind ? "FOLDER_PROJECT" : "MANUFACTURING";
  const [reason, setReason] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [qaApprover, setQaApprover] = useState("");
  const [training, setTraining] = useState<TrainingValue>(EMPTY_TRAINING);

  // One entry per equipment line; each RequestLine keeps its own fields and reports them here
  const [lineIds, setLineIds] = useState<string[]>(() => [newLineId()]);
  const [lineValues, setLineValues] = useState<Record<string, LineValue>>({});
  const [formKey, setFormKey] = useState(0);

  const [step, setStep] = useState<"form" | "review">("form");
  const [signOpen, setSignOpen] = useState(false);
  const [submitted, setSubmitted] = useState<UAMRequest | UAMBulkRequest | null>(null);

  useEffect(() => {
    api.listUAMTemplates()
      .then((t) => {
        setTemplates(t.templates);
        if (t.folder_permissions?.length) setFolderPermissions(t.folder_permissions);
        const days = (t as { temporary_login_days?: number[] }).temporary_login_days;
        if (days?.length) setTempDays(days);
      })
      .catch(() => undefined);
    api.getUAMSelectors().then(setSelectors).catch((e) => showToast(e instanceof Error ? e.message : "Failed to load approvers", "error"));
    if (currentUser) api.getUserAccess(currentUser.employee_id).then(setMyAccess).catch(() => setMyAccess([]));
  }, [showToast, currentUser]);

  useEffect(() => {
    if (isFolderKind) return;
    setOptionsLoading(true);
    api.getUAMEquipmentOptions(forOthers ? "all" : "mine")
      .then(setOptions)
      .catch((e) => showToast(e instanceof Error ? e.message : "Failed to load equipment", "error"))
      .finally(() => setOptionsLoading(false));
  }, [showToast, forOthers, isFolderKind]);

  const userTemplates = templates.filter((t) => (isFolderKind ? t.code === "FOLDER_PROJECT" : t.code !== "FOLDER_PROJECT"));
  const isFolder = isFolderKind;
  const assetTypeOf = (tpl: string) => templates.find((t) => t.code === tpl)?.asset_types[0] ?? (tpl === "FOLDER_PROJECT" ? "FOLDER" : "EQUIPMENT");
  const multi = lineIds.length > 1;
  const lines = lineIds.map((id) => lineValues[id] ?? emptyLine(id));
  const canAddLine = !isFolderKind && lines.length < MAX_LINES;

  const dirty = !!(reason || reviewer || qaApprover || training.completed
    || lines.some((l) => l.dirty) || lineIds.length > 1);

  const resetAll = () => {
    setReason(""); setReviewer(""); setQaApprover("");
    setTraining(EMPTY_TRAINING);
    setStep("form");
    setLineIds([newLineId()]); setLineValues({});
    setFormKey((k) => k + 1);
  };

  const switchTab = (next: RequestTab) => {
    if (next === tab) return;
    if (dirty) { setPendingTab(next); return; }
    resetAll();
    setTab(next);
  };

  const setLine = (v: LineValue) => setLineValues((m) => ({ ...m, [v.id]: v }));
  const addLine = () => setLineIds((ids) => [...ids, newLineId()]);
  const removeLine = (id: string) => {
    setLineIds((ids) => ids.filter((x) => x !== id));
    setLineValues((m) => { const { [id]: _drop, ...rest } = m; return rest; });
  };

  /** Same action on the same equipment in another line: not offered twice (the user may differ for "others"). */
  const takenFor = (id: string) =>
    forOthers ? [] : lines.filter((l) => l.id !== id && l.assetCode).map((l) => `${l.action}|${l.assetCode}`);

  const validationError = (): string | null => {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].error) return `${multi ? `Equipment ${i + 1}: ` : ""}${lines[i].error}`;
    }
    const seen = new Set<string>();
    for (let i = 0; i < lines.length; i++) {
      const key = `${lines[i].action}|${lines[i].assetCode}|${lines[i].holderKey}`;
      if (seen.has(key)) return `Equipment ${i + 1}: the same equipment, action and user is already in this request.`;
      seen.add(key);
    }
    if (!reason.trim()) return "Enter the reason / remarks.";
    const tErr = trainingError(training);
    if (tErr) return tErr;
    if (!reviewer) return "Select a reviewer.";
    if (!isFolder && !qaApprover) return "Select a QA approver.";
    return null;
  };

  const toReview = (e: FormEvent) => {
    e.preventDefault();
    const err = validationError();
    if (err) return showToast(err, "error");
    setStep("review");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async ({ password, reason: authReason }: { password: string; reason: string }) => {
    let attachmentId: number | undefined;
    if (training.completed === "YES" && training.file) {
      attachmentId = (await api.uploadAttachment(training.file, "training")).id;
    }
    const shared = {
      reason: reason.trim(),
      reviewer_id: reviewer,
      qa_approver_id: qaApprover || undefined,
      auth_password: password,
      auth_reason: authReason,
      training_completed: training.completed as "YES" | "NA",
      training_remark: training.completed === "NA" ? training.remark.trim() : undefined,
      training_attachment_id: attachmentId,
    };
    const lineExtras = (l: LineValue) => ({
      for_others: forOthers || undefined,
      ...l.who,
      temporary_login: l.temporary ? true : undefined,
      temporary_days: l.temporary ? l.temporaryDays : undefined,
    });
    let result: UAMRequest | UAMBulkRequest;
    if (lines.length > 1) {
      result = await api.createUAMBulk({
        plant, ...shared,
        lines: lines.map((l) => ({
          template: l.template, asset_code: l.assetCode, requested_role: l.role, action: l.action, it_executor_id: l.executor,
          form_data: { template: l.template }, ...lineExtras(l),
        })),
      });
    } else {
      const l = lines[0];
      result = await api.createUAMRequest({
        template: l.template, asset_type: assetTypeOf(l.template), asset_code: l.assetCode, requested_role: l.role, action: l.action, plant,
        it_executor_id: l.executor || undefined,
        form_data: isFolder ? { folder_path: l.folderPath, template: l.template } : { template: l.template },
        ...shared, ...lineExtras(l),
      });
    }
    setSignOpen(false);
    setSubmitted(result);
    onSubmitted?.(result);
    showToast(`${"bulk_code" in result ? result.bulk_code : result.request_code} submitted.`);
  };

  const everyone = [...(selectors?.reviewers ?? []),
    ...(selectors?.qa_approvers ?? []), ...(selectors?.it_executors ?? [])];
  const people = (list: { id: string; name: string }[] | undefined, id: string) => {
    if (!id) return "—";
    const u = (list ?? []).find((x) => x.id === id);
    return u ? `${u.name} (${u.id})` : id;
  };

  // ---------------- Success panel (Q-05)
  if (submitted) {
    const isBulk = "bulk_code" in submitted && "lines" in submitted;
    const code = isBulk ? (submitted as UAMBulkRequest).bulk_code : (submitted as UAMRequest).request_code;
    const next = submitted.pending_with;
    return (
      <Card data-testid="submit-success">
        <CardBody className="space-y-5 p-8">
          <div className="flex items-start gap-4">
            <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={32} />
            <div>
              <p className="text-lg font-bold text-slate-900">{isBulk ? "Bulk request submitted" : "Request submitted"}</p>
              <p className="text-sm text-slate-500">Your e-signed request has been recorded in the audit trail.</p>
            </div>
          </div>
          <dl className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">{isBulk ? "Bulk request number" : "Request number"}</dt>
              <dd className="mt-1 font-mono text-base font-bold text-brand-700" data-testid="submitted-code">{code}</dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Status</dt>
              <dd className="mt-1"><StatusBadge status={submitted.status} /> <span className="sr-only">{statusLabel(submitted.status)}</span></dd></div>
            {isBulk && (
              <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Equipment in this bulk</dt>
                <dd className="mt-1 text-slate-800" data-testid="submitted-count">{(submitted as UAMBulkRequest).line_count}</dd></div>
            )}
            <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Next responsible</dt>
              <dd className="mt-1 text-slate-800">{submitted.pending_stage ?? "—"}{next ? ` · ${people(everyone, next)}` : ""}</dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Notification</dt>
              <dd className="mt-1 text-slate-800">{next ? `Notification sent to ${people(everyone, next)}` : "Queued for the IT executor pool"}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Link to={isBulk ? `/uam/bulk/${code}` : `/uam/requests/${code}`}><Button>{isBulk ? "View bulk request" : "View request"}</Button></Link>
            <Button variant="secondary" onClick={onCancel}>Back to list</Button>
            <Button variant="secondary" onClick={() => { resetAll(); setSubmitted(null); }}>Raise another</Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  // ---------------- Review step (Q-05)
  if (step === "review") {
    const trainingRow: [string, string] = ["Training completed", training.completed === "YES" ? `Yes${training.file ? ` · ${training.file.name}` : ""}` : `NA · ${training.remark}`];
    const assignRows: [string, string][] = [
      ["Reviewer", people(selectors?.reviewers, reviewer)],
      ["QA approver", people(selectors?.qa_approvers, qaApprover)],
    ];
    const first = lines[0];
    const singleRows: [string, string][] = [
      ["Action", ACTION_LABELS[first.action]],
      ["Request for", forOthers ? first.forWho : `${currentUser?.name} (${currentUser?.employee_id}) · Self`],
      ...(isFolderKind ? [] : [["Template", TEMPLATE_LABELS[first.template] ?? first.template] as [string, string]]),
      [isFolder ? "Folder / project" : "Equipment / software", first.assetLabel],
      ...(isFolder ? [["Path", first.folderPath] as [string, string]] : []),
      [first.roleLabel, first.role],
      ["Plant", plant],
      ...(first.temporary ? [["Temporary login", `${first.temporaryDays} days`] as [string, string]] : []),
      trainingRow,
      ...assignRows,
      ["IT executor", first.executor ? people(selectors?.it_executors, first.executor) : "Any IT executor"],
      ["Reason / remarks", reason.trim()],
    ];
    const bulkRows: [string, string][] = [
      ["Plant", plant],
      trainingRow,
      ...assignRows,
      ["Reason / remarks", reason.trim()],
    ];
    const rows = multi ? bulkRows : singleRows;
    return (
      <Card data-testid="review-step">
        <CardHeader><CardTitle>{multi ? `Review your bulk request (${lines.length} equipment)` : "Review your request"}</CardTitle></CardHeader>
        <CardBody className="space-y-5">
          <p className="text-sm text-slate-600">
            {multi
              ? "The reviewer and QA approver decide on all the equipment below together. After QA approval each equipment goes to its own IT executor. Submitting needs your e-signature (password and reason)."
              : "Check the details below. Submitting needs your e-signature (password and reason)."}
          </p>
          <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[12rem_1fr]">
                <dt className="font-semibold text-slate-500">{k}</dt>
                <dd className="whitespace-pre-wrap break-words text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
          {multi && (
            <div className="overflow-x-auto rounded-xl border border-slate-200" data-testid="review-lines">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">#</th><th className="px-3 py-2">Template</th><th className="px-3 py-2">Equipment / software</th><th className="px-3 py-2">Action</th>
                    <th className="px-3 py-2">Role</th><th className="px-3 py-2">For</th><th className="px-3 py-2">Temp. login</th><th className="px-3 py-2">IT executor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((l, i) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2">{i + 1}</td>
                      <td className="px-3 py-2">{TEMPLATE_LABELS[l.template] ?? l.template}</td>
                      <td className="px-3 py-2">{l.assetLabel}</td>
                      <td className="px-3 py-2">{ACTION_LABELS[l.action]}</td>
                      <td className="px-3 py-2">{l.role}</td>
                      <td className="px-3 py-2">{l.forWho}</td>
                      <td className="px-3 py-2">{l.temporary ? `${l.temporaryDays} days` : "—"}</td>
                      <td className="px-3 py-2">{people(selectors?.it_executors, l.executor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setStep("form")}>Back to edit</Button>
            <Button onClick={() => setSignOpen(true)} data-testid="confirm-submit">Confirm &amp; sign</Button>
          </div>
        </CardBody>
        <CredentialsDialog
          open={signOpen}
          title="E-signature: submit request"
          description="Confirm your identity to submit this request."
          requireReason
          confirmLabel="Sign & submit"
          onConfirm={submit}
          onClose={() => setSignOpen(false)}
        />
      </Card>
    );
  }

  // ---------------- Form
  const userSelect = (value: string, onChange: (v: string) => void, list: { id: string; name: string; department?: string }[] | undefined, placeholder: string, label: string) => (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      <option value="">{placeholder}</option>
      {(list ?? []).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.id}){u.department ? ` · ${u.department}` : ""}</option>)}
    </Select>
  );
  const firstHasAction = !!lines[0]?.action;

  return (
    <form onSubmit={toReview} className="space-y-6">
      {/* Q-02: Self / Others */}
      <div role="tablist" aria-label="Request for" className="inline-flex rounded-xl border border-slate-200 bg-white/80 p-1 shadow-sm">
        {([["self", "Self", User], ["others", "Others", Users]] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            data-testid={`request-tab-${key}`}
            onClick={() => switchTab(key)}
            className={cn("flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition",
              tab === key ? "bg-brand-600 text-white shadow" : "text-slate-600 hover:bg-slate-100")}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {lineIds.map((id, i) => (
        <RequestLine
          key={`${formKey}-${id}`}
          id={id}
          index={i}
          multi={multi}
          isFolderKind={isFolderKind}
          forOthers={forOthers}
          initialTemplate={defaultTemplate}
          userTemplates={userTemplates}
          templateLabels={TEMPLATE_LABELS}
          options={options}
          optionsLoading={optionsLoading}
          myAccess={myAccess}
          folderPermissions={folderPermissions}
          tempDays={tempDays}
          selectors={selectors}
          plant={plant}
          currentEmployeeId={currentUser?.employee_id}
          currentDepartment={currentUser?.department}
          takenKeys={takenFor(id)}
          onRemove={multi ? () => removeLine(id) : undefined}
          onChange={setLine}
        />
      ))}

      {canAddLine && firstHasAction && (
        <div className="flex items-center gap-3">
          <Button type="button" variant="secondary" onClick={addLine} data-testid="add-line" aria-label="Add another equipment">
            <Plus size={16} /> Add another equipment
          </Button>
          <p className="text-xs text-slate-500">
            {multi
              ? `${lines.length} equipment in this request · one reviewer / QA decision for all, one IT executor each.`
              : "Request access to more equipment in the same submission. One reviewer and QA decision covers all of it."}
          </p>
        </div>
      )}

      {firstHasAction && (
        <>
          <Card>
            <CardHeader><CardTitle>Justification</CardTitle></CardHeader>
            <CardBody className="space-y-5">
              <Field>
                <FieldLabel>Reason / remarks *</FieldLabel>
                <Textarea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Describe the business need and the requested change..." />
              </Field>
              <TrainingSection value={training} onChange={setTraining} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader><CardTitle>Workflow assignments</CardTitle></CardHeader>
            <CardBody>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Reviewer *</FieldLabel>
                  {userSelect(reviewer, setReviewer, selectors?.reviewers, "Select reviewer", "Reviewer")}
                </Field>
                <Field>
                  <FieldLabel>{isFolder ? "QA approver (optional)" : "QA approver *"}</FieldLabel>
                  {userSelect(qaApprover, setQaApprover, selectors?.qa_approvers, isFolder ? "None" : "Select QA approver", "QA approver")}
                </Field>
              </div>
              <p className="mt-3 text-xs text-slate-500">
                {multi
                  ? "The same reviewer and QA approver decide on every equipment in this request. IT executors are chosen per equipment above."
                  : "The IT executor is chosen with the equipment above."}
              </p>
            </CardBody>
          </Card>
        </>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={!firstHasAction}>Review request</Button>
      </div>

      <ConfirmDialog
        open={pendingTab !== null}
        title="Discard entered details?"
        message={`Switching to "${pendingTab === "others" ? "Others" : "Self"}" clears the details entered so far.`}
        confirmLabel="Switch and clear"
        onConfirm={() => { resetAll(); setTab(pendingTab!); setPendingTab(null); }}
        onCancel={() => setPendingTab(null)}
      />
    </form>
  );
}
