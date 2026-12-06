import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { ToastProvider } from "./components/ui/Toast";
import { AppLayout } from "./components/layout/AppLayout";
import { RequireRole } from "./components/layout/RequireRole";
import { RequirePermission } from "./components/layout/RequirePermission";
import { PERM } from "./lib/permissions";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EquipmentMasterPage } from "./pages/EquipmentMasterPage";
import { EquipmentDetailsPage } from "./pages/EquipmentDetailsPage";
import { UserManagementPage } from "./pages/UserManagementPage";
import { InventoryReportPage } from "./pages/InventoryReportPage";
import { CreateRequestPage } from "./pages/CreateRequestPage";
import { MyRequestsPage } from "./pages/MyRequestsPage";
import { ApprovalsPage } from "./pages/ApprovalsPage";
import { ITRequestsPage } from "./pages/ITRequestsPage";
import { RequestDetailPage } from "./pages/RequestDetailPage";
import { AuditTrailPage } from "./pages/AuditTrailPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { UAMRequestsPage } from "./pages/UAMRequestsPage";
import { CreateUAMRequestPage } from "./pages/CreateUAMRequestPage";
import { UAMRequestDetailPage } from "./pages/UAMRequestDetailPage";
import { UAMBulkDetailPage } from "./pages/UAMBulkDetailPage";
import { AssetRequestsPage } from "./pages/AssetRequestsPage";
import { CreateAssetRequestPage } from "./pages/CreateAssetRequestPage";
import { AssetRequestDetailPage } from "./pages/AssetRequestDetailPage";
import { PeriodicReviewPage } from "./pages/PeriodicReviewPage";
import { BackupSchedulePage } from "./pages/BackupSchedulePage";
import { PreventiveMaintenancePage } from "./pages/PreventiveMaintenancePage";
import { PasswordVaultPage } from "./pages/PasswordVaultPage";
import { AboutPage } from "./pages/AboutPage";
import { DeactivateAllAccessPage } from "./pages/DeactivateAllAccessPage";
import { FolderRequestsPage } from "./pages/FolderRequestsPage";
import { ActiveInactiveUserReportPage } from "./pages/ActiveInactiveUserReportPage";
import { RoleManagementPage } from "./pages/RoleManagementPage";

export function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />

            <Route path="/equipment" element={<RequirePermission perm={PERM.equipmentMaster}><EquipmentMasterPage /></RequirePermission>} />
            <Route path="/equipment/:code" element={<EquipmentDetailsPage />} />
            {/* Approver Master removed: approvers are managed through user roles */}
            <Route path="/approvers" element={<Navigate to="/users" replace />} />
            <Route path="/users" element={<RequireRole roles={["ADMIN"]}><UserManagementPage /></RequireRole>} />
            <Route path="/roles" element={<RequireRole roles={["ADMIN"]}><RoleManagementPage /></RequireRole>} />
            {/* Reports module: screens granted in Role Management */}
            <Route path="/inventory" element={<RequirePermission perm={PERM.inventoryReport}><InventoryReportPage /></RequirePermission>} />
            <Route path="/reports/user-status" element={<RequirePermission perm={PERM.userStatusReport}><ActiveInactiveUserReportPage /></RequirePermission>} />

            <Route path="/requests/new" element={<RequireRole roles={["EMPLOYEE"]}><CreateRequestPage /></RequireRole>} />
            <Route path="/requests/mine" element={<RequireRole roles={["EMPLOYEE"]}><MyRequestsPage /></RequireRole>} />
            <Route path="/requests/:code" element={<RequestDetailPage />} />

            <Route path="/uam/requests" element={<RequirePermission perm={PERM.createRequest}><UAMRequestsPage /></RequirePermission>} />
            <Route path="/uam/requests/new" element={<RequireRole roles={["EMPLOYEE", "ADMIN"]}><CreateUAMRequestPage /></RequireRole>} />
            <Route path="/uam/requests/for-others" element={<RequireRole roles={["EMPLOYEE", "ADMIN"]}><CreateUAMRequestPage key="for-others" forOthers /></RequireRole>} />
            <Route path="/uam/requests/:code" element={<UAMRequestDetailPage />} />
            <Route path="/uam/bulk/:code" element={<UAMBulkDetailPage />} />
            <Route path="/uam/deactivate-all" element={<RequirePermission perm={PERM.deactivateAll}><DeactivateAllAccessPage /></RequirePermission>} />
            <Route path="/folder-requests" element={<RequirePermission perm={PERM.folderRequest}><FolderRequestsPage /></RequirePermission>} />

            <Route path="/asset-requests" element={<RequirePermission perm={PERM.assetManagement}><AssetRequestsPage /></RequirePermission>} />
            <Route path="/asset-requests/new" element={<RequireRole roles={["EMPLOYEE", "ADMIN", "INVENTORY_REQUESTOR"]}><CreateAssetRequestPage /></RequireRole>} />
            <Route path="/asset-requests/:code" element={<AssetRequestDetailPage />} />

            <Route path="/periodic-review" element={<RequirePermission perm={PERM.periodicReview}><PeriodicReviewPage /></RequirePermission>} />
            <Route path="/backup-schedule" element={<RequirePermission perm={PERM.backup}><BackupSchedulePage /></RequirePermission>} />
            <Route path="/preventive-maintenance" element={<RequirePermission perm={PERM.pm}><PreventiveMaintenancePage /></RequirePermission>} />
            <Route path="/vault" element={<RequirePermission perm={PERM.passwordVault}><PasswordVaultPage /></RequirePermission>} />

            <Route path="/approvals" element={<RequireRole roles={["HOD", "QA"]}><ApprovalsPage /></RequireRole>} />
            <Route path="/it-queue" element={<RequireRole roles={["IT"]}><ITRequestsPage /></RequireRole>} />

            <Route path="/audit" element={<AuditTrailPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/about" element={<AboutPage />} />

            <Route path="/" element={<Navigate to="/dashboard" replace />} />
          </Route>

          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </ToastProvider>
    </AuthProvider>
  );
}
