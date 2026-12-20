"use client";

import { useId, useRef, useState } from "react";

type CopyAddressProps = { address: string; label?: string; copyLabel?: string };

export function CopyAddress({ address, label = "MCP-adress", copyLabel = "Kopiera MCP-adressen" }: CopyAddressProps) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  async function copy() {
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(address);
      setStatus("copied");
    } catch {
      setStatus("failed");
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }

  return <div className="copy-address">
    <label htmlFor={id}>{label}</label>
    <div className="copy-address-row">
      <input ref={inputRef} id={id} value={address} readOnly spellCheck={false} aria-describedby={id + "-status"} onFocus={event => event.currentTarget.select()} />
      <button className="secondary copy-address-button" type="button" onClick={copy} disabled={status === "copying"} aria-label={copyLabel} title={copyLabel}>
        {status === "copied"
          ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
          : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></svg>}
      </button>
    </div>
    <p id={id + "-status"} className="form-help copy-address-status" role="status" aria-live="polite">
      {status === "copied" ? "Adressen har kopierats." : status === "failed" ? "Kunde inte kopiera automatiskt. Adressen är markerad så att du kan kopiera den själv." : "Kopiera adressen med knappen eller markera den i fältet."}
    </p>
  </div>;
}
