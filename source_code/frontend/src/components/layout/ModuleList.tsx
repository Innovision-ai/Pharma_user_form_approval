import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../ui/Toast";
import { cn } from "../../lib/cn";
import { moduleDef, moduleHome } from "../../lib/modules";
import type { ModuleCode } from "../../types";

/**
 * Every module the signed-in role may open, with a tick on the active one. Used by
 * the top-bar dropdown and the profile menu so both behave the same: choosing a
 * module opens it (when it was not ticked at sign-in), without signing in again,
 * and lands on that module's home page.
 */
export function ModuleList({ onDone, testIdPrefix }: { onDone?: () => void; testIdPrefix: string }) {
  const { currentUser, allowedModules, selectedModules, activeModule, setActiveModule, openModule, can } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<ModuleCode | null>(null);

  if (!currentUser) return null;

  const choose = async (code: ModuleCode) => {
    if (busy) return;
    if (code === activeModule) { onDone?.(); return; }
    setBusy(code);
    try {
      // Open it on the server first when needed, then make it active and go to its home page in
      // the same step: otherwise the page we are leaving would flip the active module back.
      if (!selectedModules.includes(code)) await openModule(code, { activate: false });
      setActiveModule(code);
      navigate(moduleHome(code, currentUser.role, can));
      onDone?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Could not open this module", "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <ul role="listbox" aria-label="Modules">
      {allowedModules.map((code) => {
        const isOpen = selectedModules.includes(code);
        return (
          <li key={code}>
            <button
              type="button"
              role="option"
              aria-selected={code === activeModule}
              data-testid={`${testIdPrefix}-${code}`}
              disabled={busy !== null}
              onClick={() => choose(code)}
              className={cn("flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm font-semibold hover:bg-slate-50 disabled:opacity-60",
                code === activeModule ? "text-brand-700" : "text-slate-600")}
            >
              <span>{moduleDef(code).label}</span>
              {busy === code
                ? <Loader2 size={15} className="animate-spin" />
                : code === activeModule
                  ? <Check size={15} />
                  : !isOpen && <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Open</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
