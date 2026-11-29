import { useEffect, useState } from "react";
import { AlertTriangle, FlaskConical, Shield, User } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import type { DashboardSummary } from "../types";
import { Card, CardHeader, CardTitle } from "../components/ui/Card";
import { DataTable } from "../components/ui/DataTable";
import { MetricCard } from "../components/ui/MetricCard";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";
import { formatDate } from "../lib/format";

const MY_CARDS = [
  { key: "user_uam_requests", label: "My Requests", tone: "purple" as const, icon: Shield, trend: "User access requests" },
  { key: "equipment_accessed", label: "No. of Equipment Accessed", tone: "green" as const, icon: FlaskConical, trend: "Active equipment you hold active access to in this plant" },
  { key: "user_pending_actions", label: "Pending actions", tone: "amber" as const, icon: User, trend: "Assigned to me" },
];

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getDashboardSummary()
      .then(setSummary)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load dashboard"));
  }, []);

  if (error) return <EmptyState title="Dashboard unavailable" description={error} />;
  if (!summary) return (
    <div className="space-y-8">
      <div className="skeleton h-16 w-72" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-40" />)}</div>
      <div className="skeleton h-80" />
    </div>
  );

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Overview" title="Dashboard" description="A real-time view of equipment access, approvals, and provisioning activity." />

      {summary.validation_alerts > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" />
          <p className="text-sm text-amber-800">
            <span className="font-semibold">{summary.validation_alerts} system{summary.validation_alerts > 1 ? "s" : ""} under validation</span> may require attention.{" "}
            <Link to="/equipment" className="font-semibold underline">View equipment</Link>
          </p>
        </div>
      )}

      <div>
        <p className="mb-3 text-xs font-extrabold uppercase tracking-widest text-slate-400">My activity</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MY_CARDS.map((card, i) => (
            <MetricCard key={card.key} label={card.label} value={summary[card.key as keyof DashboardSummary] as number} tone={card.tone} icon={card.icon} trend={card.trend} index={i} />
          ))}
        </div>
      </div>

      <Card>
        <CardHeader className="flex items-center justify-between">
          <div>
            <CardTitle>Requests Pending Review</CardTitle>
            <p className="mt-1 text-xs text-slate-500">Requests still in the workflow that you can see in your role</p>
          </div>
          <Link to="/uam/requests" className="text-xs font-semibold text-brand-600 hover:text-brand-700">View all requests →</Link>
        </CardHeader>
        <div data-testid="pending-review-table">
          {(summary.pending_review_requests ?? []).length === 0 && (summary.pending_bulk_requests ?? []).length === 0 ? (
            <EmptyState title="No requests are currently pending review." description="" />
          ) : (
            <DataTable
              rows={[
                ...(summary.pending_bulk_requests ?? []).map((b) => ({ ...b.lines[0], request_code: b.bulk_code, bulkCount: b.line_count, status: b.status, pending_stage: b.pending_stage, pending_with: b.pending_with, created_at: b.created_at, employee_name: b.employee_name })),
                ...summary.pending_review_requests.map((r) => ({ ...r, bulkCount: 0 })),
              ]}
              rowKey={(r) => r.request_code}
              columns={[
                { header: "Request No.", render: (r) => r.bulkCount
                  ? <span className="whitespace-nowrap"><Link to={`/uam/bulk/${r.request_code}`} className="font-semibold text-brand-600 hover:text-brand-700">{r.request_code}</Link> <span className="ml-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-700">Bulk</span></span>
                  : <Link to={`/uam/requests/${r.request_code}`} className="font-semibold text-brand-600 hover:text-brand-700">{r.request_code}</Link> },
                { header: "Requester / Beneficiary", render: (r) => (
                  <span className="font-medium text-slate-800">
                    {r.employee_name}
                    {r.for_others && r.beneficiary_name && <span className="block text-xs font-normal text-slate-500">for {r.beneficiary_name}</span>}
                  </span>
                ) },
                { header: "Asset / Folder", render: (r) => r.bulkCount ? <span>{r.bulkCount} equipment</span> : <span>{r.asset_code}{typeof r.form_data?.asset_name === "string" ? ` · ${r.form_data.asset_name}` : ""}</span> },
                { header: "Action", render: (r) => r.bulkCount ? "Various" : r.action.replace(/_/g, " ") },
                { header: "Current Pending Stage", render: (r) => (
                  <span>
                    <span className="font-semibold text-amber-700">{r.pending_stage ?? r.status}</span>
                    {r.pending_with && <span className="block text-xs text-slate-500">{r.pending_with}</span>}
                  </span>
                ) },
                { header: "Created Date", render: (r) => <span className="whitespace-nowrap text-xs text-slate-500">{formatDate(r.created_at)}</span> },
              ]}
            />
          )}
        </div>
      </Card>
    </div>
  );
}
