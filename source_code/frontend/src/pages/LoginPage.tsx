import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../components/ui/Toast";
import { Button } from "../components/ui/Button";
import { Input, Select } from "../components/ui/Input";
import { api } from "../lib/api";
import type { LoginModule, ModuleCode } from "../types";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [plants, setPlants] = useState<string[]>([]);
  const [plant, setPlant] = useState("");
  const [modules, setModules] = useState<LoginModule[]>([]);
  const [chosen, setChosen] = useState<ModuleCode[]>([]);
  const [lookingUp, setLookingUp] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const reason = sessionStorage.getItem("pharma-logout-reason");
    if (reason) { setNotice(reason); sessionStorage.removeItem("pharma-logout-reason"); }
  }, []);

  // Plants available to this username (login is allowed only for these)
  useEffect(() => {
    const id = username.trim();
    if (!id) { setPlants([]); setPlant(""); setModules([]); setChosen([]); return; }
    setLookingUp(true);
    const t = window.setTimeout(() => {
      api.getLoginPlants(id)
        .then(({ plants, modules }) => {
          setPlants(plants);
          // One plant: selected automatically; several: the user picks
          setPlant((current) => (plants.includes(current) ? current : plants.length === 1 ? plants[0] : ""));
          setModules(modules ?? []);
          const codes = (modules ?? []).map((m) => m.code);
          setChosen((current) => {
            const kept = current.filter((c) => codes.includes(c));
            return codes.length === 1 ? codes : kept;
          });
        })
        .catch(() => { setPlants([]); setModules([]); setChosen([]); })
        .finally(() => setLookingUp(false));
    }, 350);
    return () => window.clearTimeout(t);
  }, [username]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plant) return showToast("Select the plant you want to log in to.", "error");
    if (chosen.length === 0) return showToast("Select at least one module.", "error");
    setPending(true);
    try {
      // Keep the canonical module order so the first one opens after sign-in
      const ordered = modules.map((m) => m.code).filter((c) => chosen.includes(c));
      await login(username.trim(), password, plant, ordered);
      navigate("/");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not sign in", "error");
    } finally {
      setPending(false);
    }
  };

  const plantPlaceholder = !username.trim()
    ? "Enter username first"
    : lookingUp ? "Checking plants..." : "No plant access for this username";

  return (
    <div
      className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-50 bg-cover bg-center"
      style={{ backgroundImage: "url(/login-bg.svg)" }}
    >
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-md p-8"
      >
        <div className="glass-panel bg-white/75 p-10">
          <div className="flex flex-col items-center mb-8">
            <motion.img
              src="/qualizone-logo.png"
              alt="Qualizone"
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.2, type: "spring", stiffness: 200, damping: 20 }}
              className="h-28 w-auto object-contain"
            />
            <h1 className="sr-only">Qualizone</h1>
            <p className="mt-3 text-sm text-slate-500 font-medium">Equipment Access Management</p>
          </div>

          {notice && (
            <p className="mb-5 rounded-lg bg-amber-50 px-3 py-2 text-center text-xs font-medium text-amber-800">{notice}</p>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">Username</label>
              <Input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your username"
                autoComplete="username"
                disabled={pending}
                className="bg-white/60 border-white/40 shadow-inner focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">Password</label>
              <Input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
                disabled={pending}
                className="bg-white/60 border-white/40 shadow-inner focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">Plant</label>
              <Select
                required
                value={plant}
                onChange={(e) => setPlant(e.target.value)}
                disabled={pending || plants.length === 0}
                className="bg-white/60 border-white/40 shadow-inner focus:bg-white"
              >
                {plants.length === 0 && <option value="">{plantPlaceholder}</option>}
                {plants.length > 1 && <option value="">Select plant</option>}
                {plants.map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            </div>
            <fieldset disabled={pending}>
              <div className="mb-1.5 flex items-center justify-between">
                <legend className="text-sm font-semibold text-slate-700">Modules</legend>
                {modules.length > 1 && (
                  <span className="flex gap-3 text-xs font-semibold">
                    <button type="button" className="text-brand-600 hover:underline" onClick={() => setChosen(modules.map((m) => m.code))}>Select all</button>
                    <button type="button" className="text-slate-500 hover:underline" onClick={() => setChosen([])}>Clear all</button>
                  </span>
                )}
              </div>
              {modules.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 bg-white/50 px-3 py-2.5 text-xs text-slate-400">
                  {username.trim() ? (lookingUp ? "Checking modules..." : "No modules available for this username") : "Enter username first"}
                </p>
              ) : (
                <div className="grid gap-1.5 rounded-xl border border-white/40 bg-white/60 p-2 shadow-inner">
                  {modules.map((m) => (
                    <label key={m.code} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-white">
                      <input
                        type="checkbox"
                        name="modules"
                        value={m.code}
                        checked={chosen.includes(m.code)}
                        onChange={(e) => setChosen((c) => (e.target.checked ? [...c, m.code] : c.filter((x) => x !== m.code)))}
                        className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                      />
                      {m.label}
                    </label>
                  ))}
                </div>
              )}
              {modules.length > 0 && chosen.length === 0 && (
                <p className="mt-1 text-xs font-medium text-amber-700">Select at least one module to sign in.</p>
              )}
            </fieldset>
            <Button
              type="submit"
              disabled={pending || !username || !password || !plant || chosen.length === 0}
              className="mt-4 w-full h-12 text-base shadow-[0_4px_14px_0_rgb(99,102,241,0.39)] hover:shadow-[0_6px_20px_rgba(99,102,241,0.23)] hover:bg-indigo-500"
            >
              {pending ? "Authenticating..." : "Sign In"}
            </Button>
          </form>

          <div className="mt-8 text-center text-xs font-medium text-slate-400">
            <p>Demo accounts (password: password123):</p>
            <p className="mt-1 text-slate-500">EMP001, HOD001, QA001, IT001, ADM001</p>
          </div>
        </div>
      </motion.div>

      <footer className="relative z-10 flex flex-col items-center gap-1 pb-6 text-center text-xs font-medium text-slate-500">
        <span className="flex items-center gap-2">
          Powered by
          <img src="/acz-logo.png" alt="Air Care Zone" className="h-9 w-auto object-contain" />
        </span>
        <span>© {new Date().getFullYear()} Air Care Zone. All rights reserved.</span>
      </footer>
    </div>
  );
}
