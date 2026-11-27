import { useState } from "react";
import { Copy, ShieldCheck, Smartphone } from "lucide-react";
import { api } from "../../lib/api";
import { Card, CardBody, CardHeader, CardTitle } from "../ui/Card";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";
import { TotpCodeInput } from "./TotpCodeInput";

/** One-time Google Authenticator setup: scan QR (or type key), confirm with a code. */
export function TotpSetupCard({ onEnabled }: { onEnabled: () => void }) {
  const { showToast } = useToast();
  const [setup, setSetup] = useState<{ secret: string; qr_svg: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true); setError(null);
    try {
      const s = await api.setupVaultAuthenticator();
      setSetup({ secret: s.secret, qr_svg: s.qr_svg });
      setCode("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start setup");
    } finally { setBusy(false); }
  };

  const verify = async () => {
    setBusy(true); setError(null);
    try {
      await api.enableVaultAuthenticator(code);
      showToast("Google Authenticator is set up.");
      onEnabled();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed");
      setCode("");
    } finally { setBusy(false); }
  };

  const grouped = setup?.secret.match(/.{1,4}/g)?.join(" ") ?? "";

  return (
    <Card data-testid="totp-setup">
      <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck size={18} className="text-brand-600" /> Set up Google Authenticator</CardTitle></CardHeader>
      <CardBody className="space-y-4">
        <p className="text-sm text-slate-600">
          Vault passwords stay masked. To view one, you enter a 6-digit code from the Google Authenticator app on your phone.
          This is a one-time setup. If you lose your phone, ask an Admin to reset your authenticator.
        </p>
        {!setup ? (
          <Button onClick={start} disabled={busy}><Smartphone size={15} className="mr-1" />{busy ? "Preparing..." : "Set up Google Authenticator"}</Button>
        ) : (
          <div className="grid gap-5 md:grid-cols-[auto_1fr]">
            <div data-testid="totp-qr" className="w-fit rounded-xl border border-slate-200 bg-white p-2 [&_svg]:h-auto [&_svg]:max-w-[220px]"
              dangerouslySetInnerHTML={{ __html: setup.qr_svg }} />
            <ol className="list-decimal space-y-3 pl-5 text-sm text-slate-700">
              <li>Install <strong>Google Authenticator</strong> on your phone.</li>
              <li>
                Tap <strong>+</strong> → <strong>Scan a QR code</strong> and scan this code. Can't scan? Choose
                <strong> Enter a setup key</strong> and type:
                <div className="mt-1.5 flex items-center gap-2">
                  <code data-testid="totp-secret" className="rounded bg-slate-100 px-2 py-1 font-mono text-xs tracking-wider">{grouped}</code>
                  <button type="button" className="text-slate-400 hover:text-slate-700" title="Copy key"
                    onClick={() => navigator.clipboard?.writeText(setup.secret).then(() => showToast("Key copied."))}>
                    <Copy size={14} />
                  </button>
                </div>
              </li>
              <li>
                Enter the 6-digit code the app shows:
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <TotpCodeInput value={code} onChange={setCode} disabled={busy} autoFocus />
                  <Button data-testid="totp-verify" disabled={busy || code.length !== 6} onClick={verify}>
                    {busy ? "Verifying..." : "Verify & enable"}
                  </Button>
                </div>
              </li>
            </ol>
          </div>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
      </CardBody>
    </Card>
  );
}
