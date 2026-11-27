import { useEffect, useState } from "react";
import { Download, FileDown, Printer, RotateCcw } from "lucide-react";
import { api } from "../lib/api";
import type { EquipmentUserReportSection } from "../types";
import { Card } from "../components/ui/Card";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Select } from "../components/ui/Input";
import { useToast } from "../components/ui/Toast";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";
import { PrintReport, downloadCsv, printReport } from "../components/PrintReport";

type StatusFilter = "all" | "active" | "inactive";
const STATUS_LABELS: Record<StatusFilter, string> = { all: "", active: "Active", inactive: "Inactive" };

const dash = (v: string | null | undefined) => (v && String(v).trim() ? v : "—");

/** Equipment details printed as the header of each section. */
function equipmentDetails(e: EquipmentUserReportSection["equipment"]): Array<[string, string]> {
  return [
    ["Equipment Code", e.equipment_code],
    ["Equipment Name", e.name],
    ["Plant", e.plant],
    ["Department / Location", dash(e.location)],
    ["System Type", dash(e.system_type)],
    ["System ID / CS ID", [e.system_id, e.computer_system_id].filter(Boolean).join(" / ") || "—"],
    ["Application", dash(e.application_name)],
    ["Make / Model", [e.make, e.model_name].filter(Boolean).join(" / ") || "—"],
    ["Hostname", dash(e.hostname)],
    ["IP Address", dash(e.ip_address)],
  ];
}

export function ActiveInactiveUserReportPage() {
  const { showToast } = useToast();
  const [equipmentCode, setEquipmentCode] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sections, setSections] = useState<EquipmentUserReportSection[]>([]);
  const [equipmentOptions, setEquipmentOptions] = useState<Array<{ code: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.getEquipmentUserReport({ equipment_code: equipmentCode || undefined, status })
      .then((rep) => {
        setSections(rep.sections);
        // The unfiltered report lists every equipment of the plant: use it for the dropdown
        if (!equipmentCode) setEquipmentOptions(rep.sections.map((s) => ({ code: s.equipment.equipment_code, name: s.equipment.name })));
      })
      .catch((err) => showToast(err instanceof Error ? err.message : "Failed to load the report", "error"))
      .finally(() => setLoading(false));
  }, [equipmentCode, status, showToast]);

  const reset = () => { setEquipmentCode(""); setStatus("all"); };
  const title = `${status === "active" ? "Active" : status === "inactive" ? "Inactive" : "Active / Inactive"} User Report`;
  const selectedName = equipmentOptions.find((o) => o.code === equipmentCode)?.name;

  const exportCsv = () => {
    downloadCsv(
      `user-status-report-${new Date().toISOString().split("T")[0]}.csv`,
      ["Equipment Code", "Equipment Name", "Plant", "System Type", "Hostname", "IP Address",
        "Sr. No.", "User Full Name", "User ID on System", "User Role on System", "User Status on System"],
      sections.flatMap((s) => {
        const e = s.equipment;
        const head = [e.equipment_code, e.name, e.plant, e.system_type ?? "", e.hostname ?? "", e.ip_address ?? ""];
        return s.users.length
          ? s.users.map((u) => [...head, u.sr_no, u.full_name, u.user_id, u.role, u.status])
          : [[...head, "", "No users on this equipment.", "", "", ""]];
      }),
    );
  };
  const exportPdf = () => {
    showToast('Choose "Save as PDF" as the printer to export the report.');
    window.setTimeout(printReport, 300);
  };

  return (
    <PrintReport
      title={title}
      filters={{ Equipment: equipmentCode ? `${equipmentCode}${selectedName ? ` – ${selectedName}` : ""}` : "", Status: STATUS_LABELS[status] }}
    >
      <div className="space-y-6" data-testid="user-status-report">
        <div className="no-print">
          <PageHeader
            eyebrow="Reports"
            title="Active / Inactive User Report"
            description="Users holding an ID on each equipment, with their user ID, role and status on the system."
            actions={
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={printReport} disabled={loading}><Printer size={15} /> Print</Button>
                <Button variant="secondary" onClick={exportCsv} disabled={loading || sections.length === 0}><Download size={15} /> Export CSV</Button>
                <Button onClick={exportPdf} disabled={loading}><FileDown size={15} /> Export PDF</Button>
              </div>
            }
          />
        </div>

        <div data-testid="filters-row" className="no-print surface flex flex-wrap items-center gap-3 p-4">
          <div className="w-full sm:w-80">
            <Select value={equipmentCode} onChange={(e) => setEquipmentCode(e.target.value)} aria-label="Equipment">
              <option value="">All Equipment</option>
              {equipmentOptions.map((o) => <option key={o.code} value={o.code}>{o.code} · {o.name}</option>)}
            </Select>
          </div>
          <div className="w-full sm:w-44">
            <Select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label="Status">
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          </div>
          <Button variant="ghost" size="sm" onClick={reset}><RotateCcw size={14} /> Reset</Button>
          <Badge tone="blue" className="shrink-0">{sections.length} equipment</Badge>
        </div>

        {loading ? (
          <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-40" />)}</div>
        ) : sections.length === 0 ? (
          <Card><EmptyState title="No equipment found" description="No equipment matches the selected filters in this plant." /></Card>
        ) : (
          sections.map((s) => (
            <Card key={s.equipment.equipment_code} className="report-section break-inside-avoid" data-testid="report-section">
              <div className="border-b border-slate-100 p-5">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <p className="text-base font-extrabold text-slate-900">{s.equipment.equipment_code} · {s.equipment.name}</p>
                  {!s.equipment.active && <Badge tone="red">Retired</Badge>}
                  <span className="ml-auto flex gap-2 text-xs">
                    <Badge tone="green">{s.active_count} active</Badge>
                    <Badge tone="red">{s.inactive_count} inactive</Badge>
                  </span>
                </div>
                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-5">
                  {equipmentDetails(s.equipment).map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">{label}</dt>
                      <dd className="font-medium text-slate-800">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              {s.users.length === 0 ? (
                <p className="px-6 py-5 text-sm text-slate-500">No users on this equipment.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.16em] text-slate-500">
                        {["Sr. No.", "User Full Name", "User ID on System", "User Role on System", "User Status on System"].map((h) => (
                          <th key={h} className="whitespace-nowrap px-6 py-3 font-extrabold">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100/60">
                      {s.users.map((u) => (
                        <tr key={`${u.employee_id}-${u.sr_no}`}>
                          <td className="px-6 py-3 text-slate-500">{u.sr_no}</td>
                          <td className="px-6 py-3 font-medium text-slate-800">{u.full_name}<span className="ml-1 text-xs text-slate-400">({u.employee_id})</span></td>
                          <td className="px-6 py-3 font-mono text-xs text-slate-700">{u.user_id}</td>
                          <td className="px-6 py-3 text-slate-700">{u.role}</td>
                          <td className="px-6 py-3"><Badge tone={u.status === "Active" ? "green" : "red"}>{u.status}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ))
        )}
      </div>
    </PrintReport>
  );
}
