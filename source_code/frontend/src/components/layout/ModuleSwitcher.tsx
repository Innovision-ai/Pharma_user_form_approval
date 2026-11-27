import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, LayoutGrid } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { cn } from "../../lib/cn";
import { moduleDef, moduleHome } from "../../lib/modules";

/** Top-right switcher between the modules opened at sign-in (no logout). */
export function ModuleSwitcher() {
  const { currentUser, selectedModules, activeModule, setActiveModule } = useAuth();
  const navigate = useNavigate();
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
  const single = selectedModules.length < 2;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        data-testid="module-switcher"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={single}
        onClick={() => setOpen((o) => !o)}
        title={single ? "Only one module was opened at sign-in" : "Switch module"}
        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition hover:border-brand-300 hover:text-brand-700 disabled:cursor-default disabled:hover:border-slate-200 disabled:hover:text-slate-700"
      >
        <LayoutGrid size={15} className="text-brand-600" />
        <span className="hidden max-w-[11rem] truncate md:inline">{current.label}</span>
        <span className="md:hidden">{current.short}</span>
        {!single && <ChevronDown size={14} className={cn("transition", open && "rotate-180")} />}
      </button>
      {open && (
        <ul role="listbox" className="absolute right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          <li className="px-3 py-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-400">Switch module</li>
          {selectedModules.map((code) => (
            <li key={code}>
              <button
                type="button"
                role="option"
                aria-selected={code === activeModule}
                onClick={() => { setActiveModule(code); setOpen(false); navigate(moduleHome(code, currentUser.role)); }}
                className={cn("flex w-full items-center justify-between px-3 py-2 text-left text-sm font-semibold hover:bg-slate-50",
                  code === activeModule ? "text-brand-700" : "text-slate-600")}
              >
                {moduleDef(code).label}
                {code === activeModule && <Check size={15} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
