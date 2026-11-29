import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { moduleDef, moduleForPath, modulesForPath } from "../../lib/modules";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";

/** Pages of a module that is not open in this session are not shown, even by direct URL.
 *  Opening a page of another open module switches the active module; a module the role
 *  allows but that is not open yet can be opened here, without signing in again. */
export function RequireModule({ children }: { children: ReactNode }) {
  const { selectedModules, allowedModules, activeModule, setActiveModule, openModule } = useAuth();
  const { showToast } = useToast();
  const [opening, setOpening] = useState(false);
  const { pathname } = useLocation();
  const allowed = modulesForPath(pathname);
  const target = moduleForPath(pathname, activeModule, selectedModules);

  useEffect(() => {
    if (target && target !== activeModule) setActiveModule(target);
  }, [target, activeModule, setActiveModule]);

  if (allowed && !allowed.some((m) => selectedModules.includes(m))) {
    const canOpen = allowed.find((m) => allowedModules.includes(m));
    const open = async () => {
      if (!canOpen) return;
      setOpening(true);
      try { await openModule(canOpen); }
      catch (e) { showToast(e instanceof Error ? e.message : "Could not open this module", "error"); }
      finally { setOpening(false); }
    };
    return (
      <div className="flex h-full flex-col items-center justify-center text-center text-slate-500">
        <p className="text-lg font-semibold text-slate-700">Module not open</p>
        <p className="mt-1 max-w-md text-sm">
          This page belongs to {allowed.map((m) => moduleDef(m).label).join(" / ")}, which is not open in this session.
          {canOpen ? "" : " Your role cannot open it."}
        </p>
        {canOpen && (
          <Button className="mt-4" onClick={open} disabled={opening} data-testid="open-module-btn">
            {opening ? "Opening..." : `Open ${moduleDef(canOpen).label}`}
          </Button>
        )}
      </div>
    );
  }
  return <>{children}</>;
}
