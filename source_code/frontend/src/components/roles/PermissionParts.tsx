import { useState } from "react";
import {
  BarChart3, Check, ChevronDown, ChevronRight, ClipboardCheck, Database, FolderKey, Minus, RotateCcw, Save, ServerCog,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../../lib/cn";
import type { CellState } from "../../lib/permissionTree";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { Field, FieldLabel, Input, Textarea } from "../ui/Input";
import type { ESign } from "../../lib/api";

export const MODULE_ICONS: Record<string, LucideIcon> = {
  user_requests: ClipboardCheck, folder_requests: FolderKey, master: Database, gxp_it: ServerCog, reports: BarChart3,
};

/** Tri-state permission cell: a checkbox for an action, a "select all" for a module / screen. */
export function PermissionCell({ state, changed, locked, onClick, label, lockedTitle }: {
  state: CellState; changed: boolean; locked: boolean; onClick: () => void; label: string; lockedTitle?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "on" ? true : state === "partial" ? "mixed" : false}
      aria-label={label}
      title={locked ? lockedTitle ?? "IT Executor always has full access" : label}
      disabled={locked}
      onClick={onClick}
      className={cn(
        "relative mx-auto flex h-6 w-6 items-center justify-center rounded-md border-2 transition-all duration-150",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2",
        state === "on" && "border-brand-600 bg-brand-600 text-white shadow-sm shadow-brand-600/30",
        state === "partial" && "border-brand-500 bg-brand-50 text-brand-600",
        state === "off" && "border-slate-300 bg-white text-transparent hover:border-brand-400",
        locked ? "cursor-not-allowed opacity-45" : "hover:scale-110",
        changed && "ring-2 ring-amber-400 ring-offset-2",
      )}
    >
      {state === "on" && <Check size={14} strokeWidth={3} />}
      {state === "partial" && <Minus size={14} strokeWidth={3} />}
    </button>
  );
}

/** Indented tree label with expand / collapse, module icon and the "includes view" hint. */
export function TreeLabel({ node, depth, open, onToggle, requiresLabel }: {
  node: { key: string; label: string; children?: unknown[] }; depth: number; open: boolean;
  onToggle: () => void; requiresLabel?: string;
}) {
  const Icon = MODULE_ICONS[node.key];
  return (
    <div className="flex items-center gap-2">
      {node.children?.length ? (
        <button
          type="button"
          aria-label={open ? `Collapse ${node.label}` : `Expand ${node.label}`}
          aria-expanded={open}
          onClick={onToggle}
          className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
        >
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
      ) : <span className={cn("ml-1.5 mr-1 h-1.5 w-1.5 rounded-full", depth > 1 ? "bg-slate-300" : "bg-brand-300")} />}
      {Icon && <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-brand-600 shadow-sm ring-1 ring-slate-200"><Icon size={15} /></span>}
      <span className={cn(depth === 0 ? "font-bold text-slate-800" : depth === 1 ? "font-semibold text-slate-700" : "text-[13px] text-slate-500")}>{node.label}</span>
      {requiresLabel && <span className="text-[10px] font-medium text-slate-400">(includes {requiresLabel.toLowerCase()})</span>}
    </div>
  );
}

export function GridLegend() {
  return (
    <>
      <span className="flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded bg-brand-600 text-white"><Check size={10} strokeWidth={3} /></span>Granted</span>
      <span className="flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded border-2 border-brand-500 bg-brand-50 text-brand-600"><Minus size={10} strokeWidth={3} /></span>Partly granted</span>
      <span className="flex items-center gap-1.5"><span className="h-4 w-4 rounded ring-2 ring-amber-400" />Unsaved change</span>
    </>
  );
}

export function UnsavedBar({ count, summary, onDiscard, onReview }: { count: number; summary: string; onDiscard: () => void; onReview: () => void }) {
  if (count === 0) return null;
  return (
    <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4" data-testid="unsaved-bar">
      <div className="flex w-full max-w-xl items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-2xl backdrop-blur">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-sm font-extrabold text-amber-700">{count}</span>
        <p className="min-w-0 flex-1 text-sm font-semibold text-slate-700">{summary}</p>
        <Button variant="ghost" size="sm" onClick={onDiscard}><RotateCcw size={14} /> Discard</Button>
        <Button size="sm" onClick={onReview} data-testid="review-save-btn"><Save size={14} /> Review &amp; save</Button>
      </div>
    </div>
  );
}

export interface ChangeGroup { key: string; title: string; subtitle?: string; added: string[]; removed: string[] }

/** Lists each grant / revoke and asks for the e-signature (reason + own password). */
export function ChangeReviewModal({ open, groups, labelOf, onClose, onSave }: {
  open: boolean; groups: ChangeGroup[]; labelOf: Record<string, string>;
  onClose: () => void; onSave: (esign: ESign) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!reason.trim() || !password) return;
    setSaving(true);
    try {
      await onSave({ auth_password: password, auth_reason: reason.trim() });
      setReason("");
      setPassword("");
    } catch {
      // the caller has shown the error; keep the reason typed in
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Review permission changes"
      size="lg"
      onClose={() => !saving && onClose()}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button onClick={save} disabled={saving || !reason.trim() || !password} data-testid="confirm-save-btn">
          {saving ? "Saving…" : "Sign & save"}
        </Button>
      </>}
    >
      <div className="space-y-4">
        {groups.map(({ key, title, subtitle, added, removed }) => (
          <div key={key} className="rounded-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2.5">
              <p className="text-sm font-bold text-slate-800">{title}</p>
              {subtitle && <p className="text-[11px] font-semibold text-slate-400">{subtitle}</p>}
            </div>
            <ul className="divide-y divide-slate-100 text-sm">
              {added.map((k) => (
                <li key={k} className="flex items-center gap-2 px-4 py-2"><Badge tone="green">Grant</Badge><span className="text-slate-600">{labelOf[k]}</span></li>
              ))}
              {removed.map((k) => (
                <li key={k} className="flex items-center gap-2 px-4 py-2"><Badge tone="red">Revoke</Badge><span className="text-slate-600">{labelOf[k]}</span></li>
              ))}
            </ul>
          </div>
        ))}
        <div className="rounded-xl bg-brand-50/60 p-4">
          <p className="mb-3 text-xs font-semibold text-brand-800">Electronic signature: confirm with your password and give a reason. Both are stored in the audit trail.</p>
          <div className="space-y-3">
            <Field>
              <FieldLabel>Reason for change</FieldLabel>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Access review AR-2026-14" className="min-h-[72px]" data-testid="esign-reason" />
            </Field>
            <Field>
              <FieldLabel>Your password</FieldLabel>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" data-testid="esign-password" />
            </Field>
          </div>
        </div>
      </div>
    </Modal>
  );
}
