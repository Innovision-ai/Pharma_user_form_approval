import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { moduleDef, moduleForPath, modulesForPath } from "../../lib/modules";

/** Pages of a module not opened at login are denied, even by direct URL.
 *  Opening a page of another selected module switches the active module. */
export function RequireModule({ children }: { children: ReactNode }) {
  const { selectedModules, activeModule, setActiveModule } = useAuth();
  const { pathname } = useLocation();
  const allowed = modulesForPath(pathname);
  const target = moduleForPath(pathname, activeModule, selectedModules);

  useEffect(() => {
    if (target && target !== activeModule) setActiveModule(target);
  }, [target, activeModule, setActiveModule]);

  if (allowed && !allowed.some((m) => selectedModules.includes(m))) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-center text-slate-500">
        <p className="text-lg font-semibold text-slate-700">Module not open</p>
        <p className="mt-1 max-w-md text-sm">
          This page belongs to {allowed.map((m) => moduleDef(m).label).join(" / ")}, which was not selected at sign-in.
          Sign out and sign in again with that module selected.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
