import { RequestsWorkspace } from "../components/requests/RequestsWorkspace";

export { TEMPLATE_LABELS } from "../components/requests/RequestForm";

/** User Request Management → Create Request: request list + create (Self / Others). */
export function UAMRequestsPage() {
  return <RequestsWorkspace kind="user" />;
}
