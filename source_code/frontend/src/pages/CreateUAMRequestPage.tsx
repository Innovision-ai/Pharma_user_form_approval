import { useNavigate } from "react-router-dom";
import { PageHeader } from "../components/ui/PageHeader";
import { RequestForm } from "../components/requests/RequestForm";

/**
 * Direct link to the request form (/uam/requests/new, /uam/requests/for-others).
 * Self and Others are tabs of the same form; forOthers only picks the starting tab.
 */
export function CreateUAMRequestPage({ forOthers = false }: { forOthers?: boolean }) {
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="User Request Management"
        title="Create Request"
        description="Choose Self or Others, then the action. Equipment and users are listed for that action only. You review the request before signing."
      />
      <RequestForm kind="user" initialTab={forOthers ? "others" : "self"} onCancel={() => navigate("/uam/requests")} />
    </div>
  );
}
