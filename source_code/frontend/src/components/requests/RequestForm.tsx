import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, User, Users } from "lucide-react";
import { api } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { cn } from "../../lib/cn";
import type { EquipmentHolder, UAMEquipmentOption, UAMRequest, UAMSelectors, UserAccess } from "../../types";
import { Button } from "../ui/Button";
import { Card, CardBody, CardHeader, CardTitle } from "../ui/Card";
import { Field, FieldLabel, Input, Select, Textarea } from "../ui/Input";
import { CredentialsDialog } from "../ui/CredentialsDialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useToast } from "../ui/Toast";
import { StatusBadge, statusLabel } from "../StatusBadge";
import { TrainingSection, EMPTY_TRAINING, trainingError, type TrainingValue } from "./TrainingSection";
import { EquipmentNetworkInfo } from "./EquipmentNetworkInfo";

export const TEMPLATE_LABELS: Record<string, string> = {
  MANUFACTURING: "Manufacturing",
  QC: "QC",
  ERP: "ERP",
  FOLDER_PROJECT: "Folder / Project",
};

export const ACTION_LABELS: Record<string, string> = {
  CREATE: "Create",
  MODIFY: "Modify",
  ACTIVATE: "Activate",
  DEACTIVATE: "Deactivate",
  UNLOCK: "Unlock",
  CHANGE_PASSWORD: "Change password",
};
const ACTIONS = Object.keys(ACTION_LABELS);
const GRANTING_ACTIONS = ["CREATE", "ACTIVATE"];
/** Actions where a (new) role / permission is chosen; the others keep the current one. */
const ROLE_ACTIONS = ["CREATE", "MODIFY", "ACTIVATE"];
const DEFAULT_TEMPLATES = [
  { code: "MANUFACTURING", asset_types: ["EQUIPMENT"], requires_qa: true },
  { code: "QC", asset_types: ["SOFTWARE"], requires_qa: false },
  { code: "ERP", asset_types: ["SOFTWARE"], requires_qa: false },
  { code: "FOLDER_PROJECT", asset_types: ["FOLDER"], requires_qa: false },
];

/** Own account status needed on the equipment for each action (Q-04). */
const SELF_STATUS: Record<string, UAMEquipmentOption["my_status"]> = {
  CREATE: "none", MODIFY: "active", ACTIVATE: "inactive", DEACTIVATE: "active", UNLOCK: "active", CHANGE_PASSWORD: "active",
};

export type RequestKind = "user" | "folder";
export type RequestTab = "self" | "others";

interface Beneficiary { employee_id: string; name: string; email: string; department: string }
const EMPTY_BENEFICIARY: Beneficiary = { employee_id: "", name: "", email: "", department: "" };

interface RequestFormProps {
  kind: RequestKind;
  initialTab?: RequestTab;
  /** Where "Back to list" / Cancel go */
  onCancel: () => void;
  /** Called after a successful submit (e.g. to reload the list) */
  onSubmitted?: (req: UAMRequest) => void;
}

/**
 * One request form for User and Folder / Project requests (Q-02..Q-06):
 * Self / Others tabs, Action first, equipment and people filtered by the
 * action, a review step, e-signature, and a confirmation panel after submit.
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

  // Form
  const [action, setAction] = useState("");
  const [template, setTemplate] = useState(isFolderKind ? "FOLDER_PROJECT" : "MANUFACTURING");
  const [assetCode, setAssetCode] = useState("");
  const [folderName, setFolderName] = useState("");
  const [folderPath, setFolderPath] = useState("");
  const [role, setRole] = useState("");
  const [reason, setReason] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [deptApprover, setDeptApprover] = useState("");
  const [qaApprover, setQaApprover] = useState("");
  const [executor, setExecutor] = useState("");
  const [training, setTraining] = useState<TrainingValue>(EMPTY_TRAINING);
  const [temporary, setTemporary] = useState(false);
  const [temporaryDays, setTemporaryDays] = useState(10);
  const [beneficiary, setBeneficiary] = useState<Beneficiary>(EMPTY_BENEFICIARY);
  const [holders, setHolders] = useState<EquipmentHolder[]>([]);
  const [holdersLoading, setHoldersLoading] = useState(false);
  const [holderId, setHolderId] = useState("");

  const [step, setStep] = useState<"form" | "review">("form");
  const [signOpen, setSignOpen] = useState(false);
  const [submitted, setSubmitted] = useState<UAMRequest | null>(null);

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
  const isFolder = template === "FOLDER_PROJECT";
  const isManufacturing = template === "MANUFACTURING";
  const assetType = templates.find((t) => t.code === template)?.asset_types[0] ?? (isFolder ? "FOLDER" : "EQUIPMENT");
  const isCreate = action === "CREATE";
  const canBeTemporary = GRANTING_ACTIONS.includes(action);
  const choosesRole = ROLE_ACTIONS.includes(action);
  const targetCode = isFolder ? folderName.trim() : assetCode;
  const assetWord = isFolder ? "folder / project" : isManufacturing ? "equipment" : "software";

  // Q-04: equipment valid for the chosen action
  const visibleOptions = useMemo(() => {
    if (!action) return [];
    return options
      .filter((o) => (isManufacturing ? o.type !== "Software" : o.type === "Software"))
      .filter((o) => {
        if (!forOthers) return o.my_status === SELF_STATUS[action];
        if (action === "CREATE") return true;
        if (action === "ACTIVATE") return o.inactive_holders > 0;
        return o.active_holders > 0;
      });
  }, [options, isManufacturing, forOthers, action]);
  const selected = visibleOptions.find((o) => o.equipment_code === assetCode);

  // Own access records (folders, current role on the equipment)
  const myRecord = myAccess.find((a) => a.equipment_code === targetCode);
  const myFolders = useMemo(
    () => myAccess.filter((a) => a.status === (action === "ACTIVATE" ? "Inactive" : "Active")),
    [myAccess, action],
  );

  // People holding an ID (request for others, non-CREATE): active, or inactive for ACTIVATE
  useEffect(() => {
    setHolderId("");
    if (!forOthers || !action || isCreate || !targetCode) { setHolders([]); return; }
    setHoldersLoading(true);
    const t = window.setTimeout(() => {
      api.getUAMEquipmentUsers(targetCode, action === "ACTIVATE" ? "inactive" : "active")
        .then(setHolders)
        .catch(() => setHolders([]))
        .finally(() => setHoldersLoading(false));
    }, isFolder ? 400 : 0);
    return () => window.clearTimeout(t);
  }, [forOthers, action, isCreate, targetCode, isFolder]);
  const holder = holders.find((h) => h.employee_id === holderId);

  // Role kept from the current account when the action does not change it
  const currentRole = forOthers ? holder?.role : myRecord?.role;
  useEffect(() => {
    if (choosesRole) return;
    setRole(currentRole ?? "");
  }, [choosesRole, currentRole]);
  // Auto-pick a single role
  useEffect(() => {
    if (isFolder || !choosesRole) return;
    if (selected && selected.allowed_roles.length === 1) setRole(selected.allowed_roles[0]);
    else if (!selected || !selected.allowed_roles.includes(role)) setRole("");
  }, [selected, isFolder, choosesRole]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!canBeTemporary) setTemporary(false); }, [canBeTemporary]);

  const dirty = !!(action || assetCode || folderName || folderPath || reason || reviewer || deptApprover || qaApprover || executor
    || beneficiary.employee_id || beneficiary.name || holderId || training.completed);

  const resetAll = () => {
    setAction(""); setAssetCode(""); setFolderName(""); setFolderPath(""); setRole(""); setReason("");
    setReviewer(""); setDeptApprover(""); setQaApprover(""); setExecutor("");
    setTraining(EMPTY_TRAINING); setTemporary(false); setBeneficiary(EMPTY_BENEFICIARY); setHolderId("");
    setStep("form");
    if (!isFolderKind) setTemplate("MANUFACTURING");
  };

  const switchTab = (next: RequestTab) => {
    if (next === tab) return;
    if (dirty) { setPendingTab(next); return; }
    resetAll();
    setTab(next);
  };

  // Q-03: changing the action refreshes everything that depends on it
  const changeAction = (next: string) => {
    setAction(next);
    setAssetCode(""); setRole(""); setHolderId(""); setTemporary(false);
    if (isFolder) setFolderName("");
  };
  const changeTemplate = (next: string) => { setTemplate(next); setAssetCode(""); setRole(""); setHolderId(""); };

  const roleLabel = isFolder ? "Permission" : action === "MODIFY" ? "New role" : "Requested role";

  const validationError = (): string | null => {
    if (!action) return "Select the action first.";
    if (isFolder) {
      if (!folderName.trim()) return "Enter the folder / project name.";
      if (!folderPath.trim()) return "Enter the folder / project path.";
    } else if (!assetCode) {
      return `Select the ${assetWord}.`;
    }
    if (forOthers) {
      if (isCreate) {
        if (!beneficiary.employee_id.trim()) return "Enter the person's employee / user ID.";
        if (beneficiary.employee_id.trim() === currentUser?.employee_id) return "Use the Self tab for your own access.";
        if (!beneficiary.name.trim()) return "Enter the person's name.";
      } else if (!holderId) {
        return "Select the user this request is for.";
      }
    }
    if (!role) {
      return choosesRole
        ? `Select the ${isFolder ? "permission" : "role"}.`
        : `The current ${isFolder ? "permission" : "role"} could not be found for this account.`;
    }
    if (!reason.trim()) return "Enter the reason / remarks.";
    const tErr = trainingError(training);
    if (tErr) return tErr;
    if (!reviewer) return "Select a reviewer.";
    if (isManufacturing && !qaApprover) return "A QA approver is required for Manufacturing requests.";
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
    const who = forOthers
      ? isCreate
        ? {
            beneficiary_employee_id: beneficiary.employee_id.trim(),
            beneficiary_name: beneficiary.name.trim(),
            beneficiary_email: beneficiary.email.trim() || undefined,
            beneficiary_department: beneficiary.department.trim() || undefined,
          }
        : {
            beneficiary_employee_id: holder?.employee_id,
            beneficiary_name: holder?.name,
            beneficiary_department: holder?.department ?? undefined,
          }
      : {};
    const req = await api.createUAMRequest({
      template,
      asset_type: assetType,
      asset_code: targetCode,
      requested_role: role,
      action,
      reason: reason.trim(),
      plant,
      reviewer_id: reviewer,
      department_approver_id: !isManufacturing && deptApprover ? deptApprover : undefined,
      qa_approver_id: qaApprover || undefined,
      it_executor_id: executor || undefined,
      form_data: isFolder ? { folder_path: folderPath.trim(), template } : { template },
      auth_password: password,
      auth_reason: authReason,
      for_others: forOthers || undefined,
      ...who,
      training_completed: training.completed as "YES" | "NA",
      training_remark: training.completed === "NA" ? training.remark.trim() : undefined,
      training_attachment_id: attachmentId,
      temporary_login: canBeTemporary && temporary ? true : undefined,
      temporary_days: canBeTemporary && temporary ? temporaryDays : undefined,
    });
    setSignOpen(false);
    setSubmitted(req);
    onSubmitted?.(req);
    showToast(`${req.request_code} submitted.`);
  };

  const everyone = [...(selectors?.reviewers ?? []), ...(selectors?.department_approvers ?? []),
    ...(selectors?.qa_approvers ?? []), ...(selectors?.it_executors ?? [])];
  const people = (list: { id: string; name: string }[] | undefined, id: string) => {
    if (!id) return "—";
    const u = (list ?? []).find((x) => x.id === id);
    return u ? `${u.name} (${u.id})` : id;
  };

  // ---------------- Success panel (Q-05)
  if (submitted) {
    const next = submitted.pending_with;
    return (
      <Card data-testid="submit-success">
        <CardBody className="space-y-5 p-8">
          <div className="flex items-start gap-4">
            <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={32} />
            <div>
              <p className="text-lg font-bold text-slate-900">Request submitted</p>
              <p className="text-sm text-slate-500">Your e-signed request has been recorded in the audit trail.</p>
            </div>
          </div>
          <dl className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Request number</dt>
              <dd className="mt-1 font-mono text-base font-bold text-brand-700" data-testid="submitted-code">{submitted.request_code}</dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Status</dt>
              <dd className="mt-1"><StatusBadge status={submitted.status} /> <span className="sr-only">{statusLabel(submitted.status)}</span></dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Next responsible</dt>
              <dd className="mt-1 text-slate-800">{submitted.pending_stage ?? "—"}{next ? ` · ${people(everyone, next)}` : ""}</dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Notification</dt>
              <dd className="mt-1 text-slate-800">{next ? `Notification sent to ${people(everyone, next)}` : "Queued for the IT executor pool"}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Link to={`/uam/requests/${submitted.request_code}`}><Button>View request</Button></Link>
            <Button variant="secondary" onClick={onCancel}>Back to list</Button>
            <Button variant="secondary" onClick={() => { resetAll(); setSubmitted(null); }}>Raise another</Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  // ---------------- Review step (Q-05)
  if (step === "review") {
    const forWho = forOthers
      ? isCreate ? `${beneficiary.name.trim()} (${beneficiary.employee_id.trim()})` : holder ? `${holder.name} (${holder.employee_id}) · user ID ${holder.user_id}` : "—"
      : `${currentUser?.name} (${currentUser?.employee_id}) · Self`;
    const rows: [string, string][] = [
      ["Action", ACTION_LABELS[action]],
      ["Request for", forWho],
      ...(isFolderKind ? [] : [["Template", TEMPLATE_LABELS[template] ?? template] as [string, string]]),
      [isFolder ? "Folder / project" : "Equipment / software", isFolder ? folderName.trim() : selected ? `${selected.equipment_code} · ${selected.name}` : assetCode],
      ...(isFolder ? [["Path", folderPath.trim()] as [string, string]] : []),
      [roleLabel, role],
      ["Plant", plant],
      ...(canBeTemporary && temporary ? [["Temporary login", `${temporaryDays} days`] as [string, string]] : []),
      ["Training completed", training.completed === "YES" ? `Yes${training.file ? ` · ${training.file.name}` : ""}` : `NA · ${training.remark}`],
      ["Reviewer", people(selectors?.reviewers, reviewer)],
      ...(!isManufacturing ? [["Department approver", people(selectors?.department_approvers, deptApprover)] as [string, string]] : []),
      ["QA approver", people(selectors?.qa_approvers, qaApprover)],
      ["IT executor", executor ? people(selectors?.it_executors, executor) : "Any IT executor"],
      ["Reason / remarks", reason.trim()],
    ];
    return (
      <Card data-testid="review-step">
        <CardHeader><CardTitle>Review your request</CardTitle></CardHeader>
        <CardBody className="space-y-5">
          <p className="text-sm text-slate-600">Check the details below. Submitting needs your e-signature (password and reason).</p>
          <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[12rem_1fr]">
                <dt className="font-semibold text-slate-500">{k}</dt>
                <dd className="whitespace-pre-wrap break-words text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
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
  const setB = (patch: Partial<Beneficiary>) => setBeneficiary((b) => ({ ...b, ...patch }));

  const emptyOptionsMessage = (): string => {
    if (forOthers) {
      if (action === "CREATE") return `No active ${assetWord} in plant ${plant}.`;
      if (action === "ACTIVATE") return `No ${assetWord} in plant ${plant} has deactivated accounts.`;
      return `No ${assetWord} in plant ${plant} has active accounts.`;
    }
    switch (action) {
      case "CREATE": return `No ${assetWord} without an existing user ID for your department (${currentUser?.department}) in plant ${plant}.`;
      case "ACTIVATE": return `You have no deactivated account on any ${assetWord}.`;
      default: return `You have no active account on any ${assetWord} — raise a Create request first.`;
    }
  };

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

      <Card>
        <CardHeader><CardTitle>Request details</CardTitle></CardHeader>
        <CardBody className="space-y-5">
          {/* Q-03: Action first */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Action *</FieldLabel>
              <Select value={action} onChange={(e) => changeAction(e.target.value)} aria-label="Action" data-testid="field-action">
                <option value="">Select action</option>
                {ACTIONS.map((a) => <option key={a} value={a}>{ACTION_LABELS[a]}</option>)}
              </Select>
            </Field>
            {isFolderKind ? (
              <Field>
                <FieldLabel>Plant</FieldLabel>
                <Input value={plant} readOnly disabled />
              </Field>
            ) : (
              <Field>
                <FieldLabel>Template *</FieldLabel>
                <Select value={template} onChange={(e) => changeTemplate(e.target.value)} aria-label="Template" disabled={!action}>
                  {userTemplates.map((t) => <option key={t.code} value={t.code}>{TEMPLATE_LABELS[t.code] ?? t.code}</option>)}
                </Select>
              </Field>
            )}
          </div>

          {!action ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-500">
              Choose the action first — the {isFolderKind ? "folder" : "equipment"} and user lists depend on it.
            </p>
          ) : isFolder ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Folder / Project name *</FieldLabel>
                <Input
                  maxLength={40}
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  placeholder="e.g. QC Shared Drive"
                  list={!forOthers && !isCreate ? "my-folders" : undefined}
                  data-testid="field-equipment"
                  aria-label="Folder / Project name"
                />
                {!forOthers && !isCreate && (
                  <>
                    <datalist id="my-folders">
                      {myFolders.map((a) => <option key={a.equipment_code} value={a.equipment_code} />)}
                    </datalist>
                    <p className="mt-1 text-xs text-slate-500">{ACTION_LABELS[action]} needs existing access to the folder / project.</p>
                  </>
                )}
              </Field>
              {choosesRole ? (
                <Field>
                  <FieldLabel>{roleLabel} *</FieldLabel>
                  <Select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Permission">
                    <option value="">Select permission</option>
                    {folderPermissions.map((p) => <option key={p} value={p}>{p}</option>)}
                  </Select>
                </Field>
              ) : (
                <Field>
                  <FieldLabel>Current permission</FieldLabel>
                  <Input value={role || "—"} readOnly disabled />
                </Field>
              )}
              <Field className="sm:col-span-2">
                <FieldLabel>Folder / Project path *</FieldLabel>
                <Input value={folderPath} onChange={(e) => setFolderPath(e.target.value)} placeholder="e.g. \\fileserver\QC\Reports" aria-label="Folder / Project path" />
              </Field>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>{isManufacturing ? "Equipment *" : "Software *"}</FieldLabel>
                  <Select value={assetCode} onChange={(e) => { setAssetCode(e.target.value); setHolderId(""); }} disabled={visibleOptions.length === 0} aria-label="Equipment" data-testid="field-equipment">
                    <option value="">{optionsLoading ? "Loading..." : visibleOptions.length ? "Select..." : "None available"}</option>
                    {visibleOptions.map((o) => <option key={o.equipment_code} value={o.equipment_code}>{o.equipment_code} · {o.name}</option>)}
                  </Select>
                  {!optionsLoading && visibleOptions.length === 0 && <p className="mt-1 text-xs text-amber-700">{emptyOptionsMessage()}</p>}
                  {action === "UNLOCK" && (
                    <p className="mt-1 text-xs text-slate-500">Lock status is not tracked; showing {forOthers ? "equipment with active accounts" : "your active accounts"}.</p>
                  )}
                </Field>
                {choosesRole ? (
                  <Field>
                    <FieldLabel>{roleLabel} *</FieldLabel>
                    <Select value={role} onChange={(e) => setRole(e.target.value)} disabled={!selected} aria-label="Requested role">
                      <option value="">{selected ? "Select role" : "Select equipment first"}</option>
                      {(selected?.allowed_roles ?? []).map((r) => <option key={r} value={r}>{r}</option>)}
                    </Select>
                  </Field>
                ) : (
                  <Field>
                    <FieldLabel>Current role</FieldLabel>
                    <Input value={role || "—"} readOnly disabled />
                  </Field>
                )}
              </div>
              {selected && <EquipmentNetworkInfo csid={selected.computer_system_id} hostname={selected.hostname} ip={selected.ip_address} />}
            </>
          )}

          {action && canBeTemporary && (
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
                <input type="checkbox" checked={temporary} onChange={(e) => setTemporary(e.target.checked)} className="h-4 w-4 rounded" />
                Temporary login
              </label>
              {temporary && (
                <>
                  <Select value={String(temporaryDays)} onChange={(e) => setTemporaryDays(Number(e.target.value))} className="max-w-[10rem]" aria-label="Temporary login days">
                    {tempDays.map((d) => <option key={d} value={d}>{d} days</option>)}
                  </Select>
                  <p className="text-xs text-slate-500">A deactivation request is raised automatically when the period ends.</p>
                </>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      {forOthers && action && (
        <Card>
          <CardHeader><CardTitle>User the request is for</CardTitle></CardHeader>
          <CardBody className="space-y-4">
            {isCreate ? (
              <>
                <p className="text-sm text-slate-600">
                  Enter the details of the person who needs the new user ID. The password will be shared with them verbally by IT.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>Employee / user ID *</FieldLabel>
                    <Input aria-label="Beneficiary employee ID" maxLength={40} value={beneficiary.employee_id} onChange={(e) => setB({ employee_id: e.target.value })} placeholder="e.g. EMP120 or VENDOR-01" />
                  </Field>
                  <Field>
                    <FieldLabel>Name *</FieldLabel>
                    <Input aria-label="Beneficiary name" maxLength={120} value={beneficiary.name} onChange={(e) => setB({ name: e.target.value })} />
                  </Field>
                  <Field>
                    <FieldLabel>Email</FieldLabel>
                    <Input aria-label="Beneficiary email" type="email" maxLength={160} value={beneficiary.email} onChange={(e) => setB({ email: e.target.value })} />
                  </Field>
                  <Field>
                    <FieldLabel>Department / company</FieldLabel>
                    <Input aria-label="Beneficiary department" maxLength={80} value={beneficiary.department} onChange={(e) => setB({ department: e.target.value })} placeholder="e.g. QC or vendor name" />
                  </Field>
                </div>
              </>
            ) : (
              <Field>
                <FieldLabel>User *</FieldLabel>
                <Select value={holderId} onChange={(e) => setHolderId(e.target.value)} disabled={!targetCode || holdersLoading || holders.length === 0} aria-label="Beneficiary user">
                  <option value="">
                    {!targetCode ? `Select ${assetWord} first` : holdersLoading ? "Loading users..." : holders.length ? "Select user" : "No users"}
                  </option>
                  {holders.map((h) => (
                    <option key={h.employee_id} value={h.employee_id}>
                      {h.name} ({h.employee_id}) · user ID {h.user_id} · {h.role}
                    </option>
                  ))}
                </Select>
                {targetCode && !holdersLoading && holders.length === 0 && (
                  <p className="mt-1 text-xs text-amber-700">
                    {action === "ACTIVATE" ? `No deactivated accounts on this ${assetWord}.` : `No active accounts on this ${assetWord}.`}
                  </p>
                )}
              </Field>
            )}
          </CardBody>
        </Card>
      )}

      {action && (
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
                {!isManufacturing && (
                  <Field>
                    <FieldLabel>Department approver (optional)</FieldLabel>
                    {userSelect(deptApprover, setDeptApprover, selectors?.department_approvers, "None", "Department approver")}
                  </Field>
                )}
                <Field>
                  <FieldLabel>{isManufacturing ? "QA approver *" : "QA approver (optional)"}</FieldLabel>
                  {userSelect(qaApprover, setQaApprover, selectors?.qa_approvers, isManufacturing ? "Select QA approver" : "None", "QA approver")}
                </Field>
                <Field>
                  <FieldLabel>IT executor (optional)</FieldLabel>
                  {userSelect(executor, setExecutor, selectors?.it_executors, "Any IT executor", "IT executor")}
                </Field>
              </div>
            </CardBody>
          </Card>
        </>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={!action}>Review request</Button>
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
