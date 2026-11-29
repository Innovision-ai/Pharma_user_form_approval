import { useEffect, useMemo, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import type { EquipmentHolder, UAMEquipmentOption, UAMSelectors, UserAccess } from "../../types";
import { Button } from "../ui/Button";
import { Card, CardBody, CardHeader, CardTitle } from "../ui/Card";
import { Field, FieldLabel, Input, Select } from "../ui/Input";
import { EquipmentNetworkInfo } from "./EquipmentNetworkInfo";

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

/** Own account status needed on the equipment for each action (Q-04). */
const SELF_STATUS: Record<string, UAMEquipmentOption["my_status"]> = {
  CREATE: "none", MODIFY: "active", ACTIVATE: "inactive", DEACTIVATE: "active", UNLOCK: "active", CHANGE_PASSWORD: "active",
};

interface Beneficiary { employee_id: string; name: string; email: string; department: string }
const EMPTY_BENEFICIARY: Beneficiary = { employee_id: "", name: "", email: "", department: "" };

/** What one equipment line tells the form (everything that differs per equipment). */
export interface LineValue {
  id: string;
  template: string;
  action: string;
  /** Equipment / software code, or the folder name for folder requests */
  assetCode: string;
  assetLabel: string;
  folderPath: string;
  role: string;
  roleLabel: string;
  temporary: boolean;
  temporaryDays: number;
  executor: string;
  /** Beneficiary fields sent to the API (request for others) */
  who: {
    beneficiary_employee_id?: string; beneficiary_name?: string;
    beneficiary_email?: string; beneficiary_department?: string;
  };
  forWho: string;
  /** Whose account: used to spot the same equipment / action / user twice */
  holderKey: string;
  error: string | null;
  dirty: boolean;
}

interface Props {
  id: string;
  index: number;
  /** More than one line: IT executor becomes mandatory, remove buttons appear */
  multi: boolean;
  isFolderKind: boolean;
  forOthers: boolean;
  /** Template the line starts with (the first line's choice is the default for new lines) */
  initialTemplate: string;
  userTemplates: Array<{ code: string; asset_types: string[] }>;
  templateLabels: Record<string, string>;
  options: UAMEquipmentOption[];
  optionsLoading: boolean;
  myAccess: UserAccess[];
  folderPermissions: string[];
  tempDays: number[];
  selectors: UAMSelectors | null;
  plant: string;
  currentEmployeeId?: string;
  currentDepartment?: string;
  /** Equipment already chosen in other lines (with the same action) are not offered twice */
  takenKeys: string[];
  onRemove?: () => void;
  onChange: (value: LineValue) => void;
}

/**
 * One equipment line of the request form: Action, equipment / folder, role,
 * temporary login, beneficiary (request for others) and the IT executor.
 * Owns its state and reports a LineValue to the form on every change.
 */
export function RequestLine(props: Props) {
  const {
    id, index, multi, isFolderKind, forOthers, initialTemplate, userTemplates, templateLabels,
    options, optionsLoading, myAccess, folderPermissions, tempDays, selectors, plant, currentEmployeeId, currentDepartment,
    takenKeys, onRemove, onChange,
  } = props;

  const [template, setTemplate] = useState(initialTemplate);
  const [action, setAction] = useState("");
  const [assetCode, setAssetCode] = useState("");
  const [folderName, setFolderName] = useState("");
  const [folderPath, setFolderPath] = useState("");
  const [role, setRole] = useState("");
  const [temporary, setTemporary] = useState(false);
  const [temporaryDays, setTemporaryDays] = useState(10);
  const [executor, setExecutor] = useState("");
  const [beneficiary, setBeneficiary] = useState<Beneficiary>(EMPTY_BENEFICIARY);
  const [holders, setHolders] = useState<EquipmentHolder[]>([]);
  const [holdersLoading, setHoldersLoading] = useState(false);
  const [holderId, setHolderId] = useState("");

  const isFolder = template === "FOLDER_PROJECT";
  const isManufacturing = template === "MANUFACTURING";
  const isCreate = action === "CREATE";
  const canBeTemporary = GRANTING_ACTIONS.includes(action);
  const choosesRole = ROLE_ACTIONS.includes(action);
  const targetCode = isFolder ? folderName.trim() : assetCode;
  const assetWord = isFolder ? "folder / project" : isManufacturing ? "equipment" : "software";
  const roleLabel = isFolder ? "Permission" : action === "MODIFY" ? "New role" : "Requested role";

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

  // A different template means different equipment: start the line over (not on first render)
  const firstTemplate = useRef(true);
  useEffect(() => {
    if (firstTemplate.current) { firstTemplate.current = false; return; }
    setAssetCode(""); setRole(""); setHolderId("");
  }, [template]);

  // Q-03: changing the action refreshes everything that depends on it
  const changeAction = (next: string) => {
    setAction(next);
    setAssetCode(""); setRole(""); setHolderId(""); setTemporary(false);
    if (isFolder) setFolderName("");
  };

  const error = ((): string | null => {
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
        if (beneficiary.employee_id.trim() === currentEmployeeId) return "Use the Self tab for your own access.";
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
    if (multi && !executor) return "Select the IT executor.";
    return null;
  })();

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
  const forWho = forOthers
    ? isCreate
      ? `${beneficiary.name.trim()} (${beneficiary.employee_id.trim()})`
      : holder ? `${holder.name} (${holder.employee_id}) · user ID ${holder.user_id}` : "—"
    : "Self";
  const assetLabel = isFolder ? folderName.trim() : selected ? `${selected.equipment_code} · ${selected.name}` : assetCode;
  const dirty = !!(action || assetCode || folderName || folderPath || executor
    || beneficiary.employee_id || beneficiary.name || holderId);

  // Report to the form on every relevant change
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const valueKey = JSON.stringify([template, action, targetCode, folderPath, role, temporary, temporaryDays, executor, who, forWho, error, dirty, roleLabel, assetLabel, isFolder]);
  useEffect(() => {
    onChangeRef.current({
      id, template, action, assetCode: targetCode, assetLabel, folderPath: folderPath.trim(), role, roleLabel, temporary: canBeTemporary && temporary,
      temporaryDays, executor, who, forWho,
      holderKey: forOthers ? (who.beneficiary_employee_id ?? "") : (currentEmployeeId ?? ""),
      error, dirty,
    });
  }, [valueKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const userSelect = (value: string, onChangeFn: (v: string) => void, list: { id: string; name: string; department?: string }[] | undefined, placeholder: string, label: string) => (
    <Select value={value} onChange={(e) => onChangeFn(e.target.value)} aria-label={label}>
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
      case "CREATE": return `No ${assetWord} without an existing user ID for your department (${currentDepartment}) in plant ${plant}.`;
      case "ACTIVATE": return `You have no deactivated account on any ${assetWord}.`;
      default: return `You have no active account on any ${assetWord} — raise a Create request first.`;
    }
  };

  // Equipment already used by another line with the same action is not offered again (self requests)
  const offered = visibleOptions.filter((o) => o.equipment_code === assetCode || !takenKeys.includes(`${action}|${o.equipment_code}`));

  return (
    <div className="space-y-6" data-testid={`line-${index + 1}`}>
      <Card>
        <CardHeader className="flex items-center justify-between">
          <CardTitle>{multi ? `Request details · Equipment ${index + 1}` : "Request details"}</CardTitle>
          {onRemove && (
            <Button type="button" variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove equipment ${index + 1}`} data-testid={`remove-line-${index + 1}`}>
              <Trash2 size={15} /> Remove
            </Button>
          )}
        </CardHeader>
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
                <Select value={template} onChange={(e) => setTemplate(e.target.value)} aria-label="Template" disabled={!action}>
                  {userTemplates.map((t) => <option key={t.code} value={t.code}>{templateLabels[t.code] ?? t.code}</option>)}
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
                  <Select value={assetCode} onChange={(e) => { setAssetCode(e.target.value); setHolderId(""); }} disabled={offered.length === 0} aria-label="Equipment" data-testid="field-equipment">
                    <option value="">{optionsLoading ? "Loading..." : offered.length ? "Select..." : "None available"}</option>
                    {offered.map((o) => <option key={o.equipment_code} value={o.equipment_code}>{o.equipment_code} · {o.name}</option>)}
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

          {action && (
            <Field className="sm:max-w-md">
              <FieldLabel>{multi ? "IT executor *" : "IT executor (optional)"}</FieldLabel>
              {userSelect(executor, setExecutor, selectors?.it_executors, multi ? "Select IT executor" : "Any IT executor", "IT executor")}
              {multi && <p className="mt-1 text-xs text-slate-500">This IT executor handles only this equipment after approval.</p>}
            </Field>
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
    </div>
  );
}
