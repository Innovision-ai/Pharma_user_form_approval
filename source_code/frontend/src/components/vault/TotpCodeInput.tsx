import { Input } from "../ui/Input";

/** 6-digit authenticator code: digits only, one-time-code autofill. */
export function TotpCodeInput({ value, onChange, disabled, autoFocus }: {
  value: string; onChange: (v: string) => void; disabled?: boolean; autoFocus?: boolean;
}) {
  return (
    <Input
      data-testid="totp-code-input"
      aria-label="6-digit authenticator code"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="\d{6}"
      maxLength={6}
      placeholder="000000"
      autoFocus={autoFocus}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      className="max-w-[12rem] text-center font-mono text-lg tracking-[0.4em]"
    />
  );
}
