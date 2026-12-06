/** Role Management permission keys (backend: app/permissions.py). A key may name a
 *  module or screen: it is held when any action under it is granted. */
export const PERM = {
  createRequest: "user_requests.create_request",
  deactivateAll: "user_requests.deactivate_all",
  folderRequest: "folder_requests.folder_request",
  equipmentMaster: "master.equipment_master",
  assetManagement: "master.asset_management",
  pm: "gxp_it.preventive_maintenance",
  pmEdit: "gxp_it.preventive_maintenance.edit",
  periodicReview: "gxp_it.periodic_review",
  periodicReviewEdit: "gxp_it.periodic_review.edit",
  backup: "gxp_it.backup_schedule",
  backupCreate: "gxp_it.backup_schedule.create",
  passwordVault: "gxp_it.password_vault",
  inventoryReport: "reports.inventory",
  userStatusReport: "reports.user_status",
} as const;

export function hasPermission(granted: string[] | undefined, key: string): boolean {
  return (granted ?? []).some((p) => p === key || p.startsWith(key + "."));
}
