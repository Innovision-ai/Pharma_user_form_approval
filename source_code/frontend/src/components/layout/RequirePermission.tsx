import type { ReactNode } from "react";
import { useAuth } from "../../context/AuthContext";

/** Page guard driven by Role Management: the role must hold `perm` (a screen or one of its actions). */
export function RequirePermission({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useAuth();

  if (!can(perm)) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-center text-slate-500">
        <p className="text-lg font-semibold text-slate-700">Access restricted</p>
        <p className="mt-1 text-sm">Your role does not have permission to view this page. Ask your IT Executor to grant it in Role Management.</p>
      </div>
    );
  }

  return <>{children}</>;
}
