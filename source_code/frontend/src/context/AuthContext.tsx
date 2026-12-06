import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, setToken } from "../lib/api";
import { hasPermission } from "../lib/permissions";
import type { ModuleCode, User } from "../types";

const ACTIVE_MODULE_KEY = "pharma-active-module";

/** Auto log off after this many minutes without mouse / keyboard activity. */
const IDLE_TIMEOUT_MINUTES = 15;

interface AuthContextValue {
  currentUser: User | null;
  /** Plant chosen at login; every page shows only this plant's data. */
  plant: string | null;
  loading: boolean;
  /** Modules opened at login (sidebar, routes and switcher show only these) */
  selectedModules: ModuleCode[];
  /** Module whose menu is shown; switching does not log out */
  activeModule: ModuleCode | null;
  setActiveModule: (module: ModuleCode) => void;
  /** Every module the user's role may open (the switcher offers all of them) */
  allowedModules: ModuleCode[];
  /** Open a module that was not ticked at sign-in (no new login) and, unless `activate` is false, make it the active one */
  openModule: (module: ModuleCode, opts?: { activate?: boolean }) => Promise<void>;
  login: (username: string, password: string, plant: string, modules: ModuleCode[]) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  /** Role holds this permission: a leaf ("gxp_it.periodic_review.edit"), a screen or a module (any action under it) */
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeModule, setActiveModuleState] = useState<ModuleCode | null>(
    () => (localStorage.getItem(ACTIVE_MODULE_KEY) as ModuleCode | null) || null);
  const idleTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    (async () => {
      try {
        const token = localStorage.getItem("pharma-jwt-token");
        if (token) {
          setToken(token);
          const user = await api.whoAmI();
          setCurrentUser(user);
        }
      } catch (err) {
        setToken(null);
        setCurrentUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const setActiveModule = useCallback((module: ModuleCode) => {
    setActiveModuleState(module);
    localStorage.setItem(ACTIVE_MODULE_KEY, module);
  }, []);

  const login = async (username: string, password: string, plant: string, modules: ModuleCode[]) => {
    const { access_token } = await api.login(username, password, plant, modules);
    setToken(access_token);
    const user = await api.whoAmI();
    setActiveModule((user.selected_modules ?? modules)[0]);
    setCurrentUser(user);
  };

  const logout = useCallback(() => {
    setToken(null);
    setCurrentUser(null);
    localStorage.removeItem(ACTIVE_MODULE_KEY);
    setActiveModuleState(null);
  }, []);

  const refreshUser = async () => setCurrentUser(await api.whoAmI());

  const allowedModules = (currentUser?.allowed_modules ?? currentUser?.selected_modules ?? []) as ModuleCode[];
  const openModule = useCallback(async (module: ModuleCode, opts?: { activate?: boolean }) => {
    const open = currentUser?.selected_modules ?? [];
    if (!open.includes(module)) {
      // The server only serves the modules in the session token: ask it for a token that includes this one
      const { access_token } = await api.setSessionModules([...open, module]);
      setToken(access_token);
      setCurrentUser(await api.whoAmI());
    }
    if (opts?.activate !== false) setActiveModule(module);
  }, [currentUser, setActiveModule]);

  // Auto log off on inactivity (password policy)
  useEffect(() => {
    if (!currentUser) return;
    const reset = () => {
      window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(() => {
        logout();
        sessionStorage.setItem("pharma-logout-reason", `Signed out after ${IDLE_TIMEOUT_MINUTES} minutes of inactivity.`);
        window.location.assign("/login");
      }, IDLE_TIMEOUT_MINUTES * 60_000);
    };
    const events = ["mousemove", "mousedown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      window.clearTimeout(idleTimer.current);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [currentUser, logout]);

  const plant = currentUser ? currentUser.selected_plant ?? currentUser.plant : null;
  const can = useCallback((permission: string) => hasPermission(currentUser?.permissions, permission), [currentUser]);
  const selectedModules = currentUser?.selected_modules ?? [];
  // Fall back to the first opened module if the stored one is not open in this session
  const effectiveModule = activeModule && selectedModules.includes(activeModule) ? activeModule : selectedModules[0] ?? null;

  return (
    <AuthContext.Provider
      value={{ currentUser, plant, loading, selectedModules, activeModule: effectiveModule, setActiveModule, allowedModules, openModule, login, logout, refreshUser, can }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
