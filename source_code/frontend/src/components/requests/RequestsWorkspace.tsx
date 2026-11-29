import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { api } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { formatDate } from "../../lib/format";
import type { UAMBulkRequest, UAMRequest } from "../../types";
import { Card } from "../ui/Card";
import { DataTable } from "../ui/DataTable";
import { PageHeader } from "../ui/PageHeader";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input, Select } from "../ui/Input";
import { StatusBadge } from "../StatusBadge";
import { useToast } from "../ui/Toast";
import { ACTION_LABELS, RequestForm, TEMPLATE_LABELS, type RequestKind, type RequestTab } from "./RequestForm";

const STATUS_OPTIONS: [string, string][] = [
  ["PENDING_REVIEW", "Pending review"],
  ["PENDING_DEPARTMENT_APPROVAL", "Department approval"],
  ["PENDING_QA_APPROVAL", "QA approval"],
  ["PENDING_EXECUTION", "Pending execution"],
  ["IN_EXECUTION", "With IT (bulk in execution)"],
  ["PENDING_INITIATOR_ACK", "Awaiting acknowledgement"],
  ["CORRECTION_REQUIRED", "Correction required"],
  ["SUSPENDED", "Suspended"],
  ["COMPLETED", "Completed"],
  ["REJECTED", "Rejected"],
  ["CANCELLED", "Cancelled"],
];

type Row =
  | { kind: "single"; req: UAMRequest; key: string; created: string }
  | { kind: "bulk"; bulk: UAMBulkRequest; key: string; created: string };

function assetLabel(r: UAMRequest) {
  const name = r.form_data?.asset_name as string | undefined;
  return name ? `${r.asset_code} · ${name}` : r.asset_code;
}

const COPY: Record<RequestKind, { title: string; description: string; createLabel: string; formTitle: string }> = {
  user: {
    title: "Requests",
    description: "User ID requests for equipment and software in the selected plant: review, approval, IT execution and acknowledgement.",
    createLabel: "Create Request",
    formTitle: "Create Request",
  },
  folder: {
    title: "Folder / Project Requests",
    description: "Access requests for shared folders and projects in the selected plant.",
    createLabel: "Raise Folder / Project Request",
    formTitle: "Raise Folder / Project Request",
  },
};

/**
 * Q-01 / Q-06: the request list anchors the page; "Create" opens the form in
 * place (?new=self|others). Filters live in the URL so returning from a
 * request's detail page restores them.
 */
export function RequestsWorkspace({ kind }: { kind: RequestKind }) {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const search = params.get("q") ?? "";
  const creating = params.get("new");
  const [items, setItems] = useState<UAMRequest[]>([]);
  const [bulks, setBulks] = useState<UAMBulkRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const copy = COPY[kind];

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: key !== "new" });
  };

  const load = useCallback(() => {
    setLoading(true);
    const lines = api.listUAMRequests({ kind, status: status || undefined }).then(setItems);
    // Bulk requests (several equipment, one decision) are listed once, by their shared number
    const bulkList = kind === "user"
      ? api.listUAMBulk({ status: status || undefined }).then(setBulks).catch(() => setBulks([]))
      : Promise.resolve(setBulks([]));
    Promise.all([lines, bulkList])
      .catch((err) => showToast(err instanceof Error ? err.message : "Failed to load requests", "error"))
      .finally(() => setLoading(false));
  }, [kind, status, showToast]);
  useEffect(load, [load]);

  const canCreate = currentUser?.role === "EMPLOYEE" || currentUser?.role === "ADMIN";
  const q = search.trim().toLowerCase();
  // One row type for both: a bulk header stands for all of its equipment
  const all: Row[] = [
    ...bulks.map((b): Row => ({ kind: "bulk", bulk: b, key: `bulk-${b.bulk_code}`, created: b.created_at })),
    ...items.map((r): Row => ({ kind: "single", req: r, key: r.request_code, created: r.created_at })),
  ].sort((a, b) => b.created.localeCompare(a.created));
  const rowText = (r: Row) => r.kind === "bulk"
    ? `${r.bulk.bulk_code} ${r.bulk.employee_name} bulk ${r.bulk.lines.map((l) => l.asset_code).join(" ")}`
    : `${r.req.request_code} ${r.req.asset_code} ${r.req.employee_name} ${r.req.beneficiary_name ?? ""} ${r.req.action}`;
  const rows = q ? all.filter((r) => rowText(r).toLowerCase().includes(q)) : all;
  const listUrl = location.pathname + location.search;

  if (creating && canCreate) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <PageHeader
          eyebrow={kind === "folder" ? "Folder Request Management" : "User Request Management"}
          title={copy.formTitle}
          description="Choose Self or Others, then the action. Equipment and users are listed for that action only. You review the request before signing."
        />
        <RequestForm
          key={creating}
          kind={kind}
          initialTab={creating === "others" ? "others" : ("self" as RequestTab)}
          onCancel={() => setParam("new", null)}
          onSubmitted={load}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workflow"
        title={copy.title}
        description={copy.description}
        actions={canCreate && (
          <Button data-testid="create-request-btn" onClick={() => setParam("new", "self")}><Plus size={16} /> {copy.createLabel}</Button>
        )}
      />

      <div className="surface flex flex-wrap items-center gap-3 p-4">
        <Input
          value={search}
          onChange={(e) => setParam("q", e.target.value)}
          placeholder="Search request, asset, person..."
          className="max-w-xs"
          aria-label="Search requests"
        />
        <Select value={status} onChange={(e) => setParam("status", e.target.value)} className="max-w-xs" aria-label="Status">
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <Badge tone="blue">{rows.length} requests</Badge>
      </div>

      <Card>
        {loading ? (
          <div className="space-y-3 p-6">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="skeleton h-12" />)}</div>
        ) : (
          <DataTable
            rows={rows}
            rowKey={(r) => r.key}
            emptyMessage="No requests found."
            columns={[
              {
                header: "Request",
                render: (r: Row) => r.kind === "bulk"
                  ? (
                    <span className="whitespace-nowrap">
                      <Link state={{ from: listUrl }} className="font-semibold text-brand-600 hover:text-brand-700" to={`/uam/bulk/${r.bulk.bulk_code}`}>{r.bulk.bulk_code}</Link>
                      <Badge tone="blue" className="ml-2">Bulk</Badge>
                    </span>
                  )
                  : <Link state={{ from: listUrl }} className="font-semibold text-brand-600 hover:text-brand-700" to={`/uam/requests/${r.req.request_code}`}>{r.req.request_code}</Link>,
              },
              ...(kind === "user" ? [{ header: "Template", render: (r: Row) => {
                const t = r.kind === "bulk" ? r.bulk.template : r.req.template;
                return <Badge tone="purple">{TEMPLATE_LABELS[t] ?? t}</Badge>;
              } }] : []),
              {
                header: kind === "folder" ? "Folder / project" : "Asset",
                render: (r: Row) => r.kind === "bulk" ? <span className="text-slate-700">{r.bulk.line_count} equipment</span> : assetLabel(r.req),
              },
              { header: "Action", render: (r: Row) => r.kind === "bulk" ? <span className="text-slate-400">Various</span> : ACTION_LABELS[r.req.action] ?? r.req.action },
              { header: kind === "folder" ? "Permission" : "Role", render: (r: Row) => r.kind === "bulk" ? <span className="text-slate-400">Various</span> : r.req.requested_role },
              { header: "Initiator", render: (r: Row) => r.kind === "bulk" ? r.bulk.employee_name : r.req.employee_name },
              {
                header: "For",
                render: (r: Row) => {
                  if (r.kind === "bulk") return <span className="text-slate-400">Various</span>;
                  return r.req.for_others
                    ? <span className="text-sm">{r.req.beneficiary_name} <span className="text-xs text-slate-400">({r.req.beneficiary_employee_id})</span></span>
                    : <span className="text-slate-400">Self</span>;
                },
              },
              { header: "Status", render: (r: Row) => <StatusBadge status={r.kind === "bulk" ? r.bulk.status : r.req.status} /> },
              {
                header: "Pending with",
                render: (r: Row) => {
                  const x = r.kind === "bulk" ? r.bulk : r.req;
                  return x.pending_stage
                    ? <span className="whitespace-nowrap text-sm">{x.pending_stage}{x.pending_with ? <span className="text-xs text-slate-400"> · {x.pending_with}</span> : null}</span>
                    : <span className="text-slate-400">—</span>;
                },
              },
              { header: "Created", render: (r: Row) => <span className="whitespace-nowrap">{formatDate(r.created)}</span> },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
