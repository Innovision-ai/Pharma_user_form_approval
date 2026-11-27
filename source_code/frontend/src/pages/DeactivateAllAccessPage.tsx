import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { UserMinus } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { formatDate } from "../lib/format";
import type { UAMSelectors, UserAccess } from "../types";
import { Button } from "../components/ui/Button";
import { Card, CardBody, CardHeader, CardTitle } from "../components/ui/Card";
import { DataTable } from "../components/ui/DataTable";
import { Field, FieldLabel, Select, Textarea } from "../components/ui/Input";
import { PageHeader } from "../components/ui/PageHeader";
import { CredentialsDialog } from "../components/ui/CredentialsDialog";
import { useToast } from "../components/ui/Toast";

type Result = { created_requests: string[]; count: number; skipped: string[] };

/**
 * Self-service bulk deactivation: the signed-in user asks for every user ID
 * they hold to be deactivated (one DEACTIVATE request per system, each going
 * through the normal review and IT execution).
 */
export function DeactivateAllAccessPage() {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const [access, setAccess] = useState<UserAccess[] | null>(null);
  const [selectors, setSelectors] = useState<UAMSelectors | null>(null);
  const [reason, setReason] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [executor, setExecutor] = useState("");
  const [signOpen, setSignOpen] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const load = () => {
    if (!currentUser) return;
    api.getUserAccess(currentUser.employee_id)
      .then((rows) => setAccess(rows.filter((a) => a.status === "Active")))
      .catch((e) => { setAccess([]); showToast(e instanceof Error ? e.message : "Failed to load your access", "error"); });
  };
  useEffect(load, [currentUser]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.getUAMSelectors().then(setSelectors).catch(() => setSelectors(null)); }, []);

  const next = () => {
    if (!reason.trim()) return showToast("Enter the reason for deactivation.", "error");
    if (!reviewer) return showToast("Select a reviewer.", "error");
    setSignOpen(true);
  };

  const sign = async ({ password, reason: authReason }: { password: string; reason: string }) => {
    const res = await api.selfDeactivate({
      reason: reason.trim(), reviewer_id: reviewer, it_executor_id: executor || undefined,
      auth_password: password, auth_reason: authReason,
    });
    setSignOpen(false);
    setResult(res);
    load();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="User Request Management"
        title="Deactivate All My Access"
        description="Raise a deactivation request for every system where you currently hold an active user ID. Each request goes through the normal review and IT execution."
      />

      {result ? (
        <Card data-testid="deactivate-result">
          <CardBody className="space-y-3 p-6 text-sm text-slate-700">
            {result.count === 0 ? (
              <p>No new requests were needed: you hold no active user IDs in this plant, or their deactivation is already in progress.</p>
            ) : (
              <>
                <p className="font-semibold text-slate-900">{result.count} deactivation request{result.count > 1 ? "s were" : " was"} raised for review:</p>
                <ul className="flex flex-wrap gap-2">
                  {result.created_requests.map((c) => (
                    <li key={c}>
                      <Link className="rounded-md bg-brand-50 px-2 py-1 font-mono text-xs font-semibold text-brand-700" to={`/uam/requests/${c}`}>{c}</Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {result.skipped.length > 0 && (
              <p className="text-slate-500">Skipped (already being deactivated or in another plant): {result.skipped.join(", ")}</p>
            )}
            <div className="flex gap-2 pt-2">
              <Link to="/uam/requests"><Button variant="secondary">Go to requests</Button></Link>
              <Button variant="secondary" onClick={() => { setResult(null); setReason(""); }}>Done</Button>
            </div>
          </CardBody>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader><CardTitle>Access that will be deactivated</CardTitle></CardHeader>
            {access === null ? (
              <div className="space-y-3 p-6">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-10" />)}</div>
            ) : (
              <DataTable
                rows={access}
                rowKey={(a) => a.equipment_code}
                emptyMessage="You hold no active user IDs."
                columns={[
                  { header: "Equipment / folder", render: (a) => <span className="font-medium">{a.equipment_code} · {a.equipment_name}</span> },
                  { header: "User ID", render: (a) => <span className="font-mono text-xs">{a.user_id}</span> },
                  { header: "Role", render: (a) => a.role },
                  { header: "Granted", render: (a) => <span className="whitespace-nowrap">{formatDate(a.granted_date)}</span> },
                ]}
              />
            )}
          </Card>

          <Card>
            <CardHeader><CardTitle>Request details</CardTitle></CardHeader>
            <CardBody className="space-y-4">
              <Field>
                <FieldLabel>Reason *</FieldLabel>
                <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Moving to another department / leaving the organisation" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Reviewer *</FieldLabel>
                  <Select aria-label="Reviewer" value={reviewer} onChange={(e) => setReviewer(e.target.value)}>
                    <option value="">Select reviewer</option>
                    {(selectors?.reviewers ?? []).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.id})</option>)}
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>IT executor (optional)</FieldLabel>
                  <Select aria-label="IT executor" value={executor} onChange={(e) => setExecutor(e.target.value)}>
                    <option value="">Any IT executor</option>
                    {(selectors?.it_executors ?? []).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.id})</option>)}
                  </Select>
                </Field>
              </div>
              <div className="flex justify-end">
                <Button variant="danger" onClick={next} disabled={!access || access.length === 0}>
                  <UserMinus size={16} /> Deactivate all my access
                </Button>
              </div>
            </CardBody>
          </Card>
        </>
      )}

      <CredentialsDialog
        open={signOpen}
        title="E-signature: deactivate all my access"
        description="Confirm your identity to raise the deactivation requests."
        requireReason
        confirmLabel="Sign & raise requests"
        onConfirm={sign}
        onClose={() => setSignOpen(false)}
      />
    </div>
  );
}
