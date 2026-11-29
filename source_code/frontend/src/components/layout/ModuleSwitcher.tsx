import { useEffect, useRef, useState } from "react";
import { ChevronDown, LayoutGrid } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { cn } from "../../lib/cn";
import { moduleDef } from "../../lib/modules";
import { ModuleList } from "./ModuleList";

/** Top-bar switcher: every module the role allows, opened on demand (no logout, no new sign-in). */
export function ModuleSwitcher() {
  const { currentUser, allowedModules, activeModule } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!currentUser || !activeModule) return null;
  const current = moduleDef(activeModule);
  const single = allowedModules.length < 2;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        data-testid="module-switcher"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={single}
        onClick={() => setOpen((o) => !o)}
        title={single ? "Your role has only one module" : "Switch module"}
        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition hover:border-brand-300 hover:text-brand-700 disabled:cursor-default disabled:hover:border-slate-200 disabled:hover:text-slate-700"
      >
        <LayoutGrid size={15} className="text-brand-600" />
        <span className="hidden max-w-[11rem] truncate md:inline">{current.label}</span>
        <span className="md:hidden">{current.short}</span>
        {!single && <ChevronDown size={14} className={cn("transition", open && "rotate-180")} />}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl" data-testid="module-menu">
          <p className="px-4 py-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-400">Switch module</p>
          <ModuleList testIdPrefix="switch-module" onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
