import { useEffect, useState } from "react";
import { Copy, Timer } from "lucide-react";
import { api } from "../../lib/api";
import type { VaultEntry } from "../../types";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";
import { TotpCodeInput } from "./TotpCodeInput";

/** View-only reveal: verify a Google Authenticator code, show the password for a
 *  limited time, then mask it again. The password is never kept after closing. */
export function RevealPasswordDialog({ entry, onClose }: { entry: VaultEntry; onClose: () => void }) {
  const { showToast } = useToast();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [left, setLeft] = useState(0);

  // Countdown, then re-mask
  useEffect(() => {
    if (password === null) return;
    if (left <= 0) { setPassword(null); setCode(""); return; }
    const t = window.setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [password, left]);

  // Re-mask when the tab is hidden
  useEffect(() => {
    const hide = () => { if (document.hidden) { setPassword(null); setLeft(0); } };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  const close = () => { setPassword(null); onClose(); };

  const verify = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api.revealVaultPassword(entry.id, code);
      setPassword(r.password);
      setLeft(r.reveal_seconds);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed");
      setCode("");
    } finally { setBusy(false); }
  };

  return (
    <Modal
      open
      title={`View password — ${entry.equipment_name}`}
      onClose={close}
      footer={password !== null ? (
        <Button variant="secondary" onClick={close}>Hide & close</Button>
      ) : (
        <>
          <Button variant="secondary" onClick={close}>Cancel</Button>
          <Button data-testid="totp-verify" disabled={busy || code.length !== 6} onClick={verify}>{busy ? "Verifying..." : "Verify"}</Button>
        </>
      )}
    >
      {password !== null ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <code data-testid={`vault-revealed-${entry.id}`} className="flex-1 select-all rounded-lg bg-slate-100 px-3 py-2 font-mono text-base text-slate-900">{password}</code>
            <Button variant="secondary" size="sm" title="Copy password"
              onClick={() => navigator.clipboard?.writeText(password).then(() => showToast("Password copied."))}>
              <Copy size={14} />
            </Button>
          </div>
          <p data-testid="reveal-countdown" className="flex items-center gap-1.5 text-xs font-semibold text-amber-700">
            <Timer size={13} /> Hidden again in {left}s
          </p>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) verify(); }}>
          <p className="text-sm text-slate-600">Enter the 6-digit code from Google Authenticator to view this password.</p>
          <TotpCodeInput value={code} onChange={setCode} disabled={busy} autoFocus />
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
        </form>
      )}
    </Modal>
  );
}
