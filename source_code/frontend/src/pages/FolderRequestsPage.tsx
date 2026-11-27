import { RequestsWorkspace } from "../components/requests/RequestsWorkspace";

/** Folder Request Management → Raise Folder / Project Request (same pattern as user requests). */
export function FolderRequestsPage() {
  return <RequestsWorkspace kind="folder" />;
}
