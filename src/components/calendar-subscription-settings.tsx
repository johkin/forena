"use client";

import { useEffect, useState } from "react";
import { CopyAddress } from "@/components/copy-address";
import { requestCalendarSubscription, type CalendarAction, type CalendarSubscription } from "@/lib/calendar-subscription-client";

export function CalendarProfileLink() {
  return <a href="#calendar">Prenumerera på kalender<span aria-hidden="true">›</span></a>;
}

function CalendarInstructions() {
  return <div className="calendar-instructions">
    <h3>Lägg till länken i din kalenderapp</h3>
    <p className="form-help">Prenumerera via länken för att få ändringar automatiskt. Om du importerar en fil får du bara en kopia. Kalenderappen styr hur ofta den hämtar ändringar.</p>
    <details className="overview-details">
      <summary>Google Kalender</summary>
      <ol>
        <li>Öppna <a href="https://calendar.google.com/" target="_blank" rel="noopener noreferrer">calendar.google.com</a> i en webbläsare på en dator.</li>
        <li>Klicka på <strong>+</strong> vid <strong>Andra kalendrar</strong> och välj <strong>Från webbadress</strong>.</li>
        <li>Klistra in länken och välj <strong>Lägg till kalender</strong>. Låt kalendern vara privat.</li>
      </ol>
    </details>
    <details className="overview-details">
      <summary>Apple Kalender</summary>
      <p><strong>iPhone och iPad</strong></p>
      <ol>
        <li>Öppna Kalender och tryck på <strong>Kalendrar</strong> och sedan <strong>Lägg till kalender</strong>.</li>
        <li>Välj <strong>Lägg till prenumererad kalender</strong>, klistra in länken och tryck på <strong>Prenumerera</strong>. Spara kalendern.</li>
      </ol>
      <p><strong>Mac</strong></p>
      <ol>
        <li>Öppna Kalender och välj <strong>Arkiv → Ny kalenderprenumeration</strong>.</li>
        <li>Klistra in länken, välj <strong>Prenumerera</strong> och klicka på <strong>OK</strong>.</li>
      </ol>
    </details>
    <details className="overview-details">
      <summary>Outlook på webben</summary>
      <ol>
        <li>Öppna Kalender i Outlook och välj <strong>Lägg till kalender</strong>.</li>
        <li>Välj <strong>Prenumerera från webben</strong> och klistra in länken.</li>
        <li>Ge kalendern ett namn och välj <strong>Importera</strong>.</li>
      </ol>
    </details>
    <details className="overview-details">
      <summary>Hur visas mina svar?</summary>
      <p>Aktiviteten är preliminär före kallelsen och bekräftad när kallelsen har skickats. Inställda aktiviteter markeras som inställda.</p>
      <p>Svara i Förena. Fram tills du svarar står kallelsen som obesvarad. Ett ja markeras som accepterat. Ett nej döljer aktiviteten i kalendern. Om flera i familjen är kallade försvinner den först när alla har tackat nej.</p>
      <p>Vilka markeringar du ser beror på kalenderappen.</p>
    </details>
  </div>;
}

type SettingsProps = {
  subscription: CalendarSubscription;
  pending: boolean;
  onAction: (action: CalendarAction) => void;
};

function ManageCalendarLink({ pending, onAction }: Pick<SettingsProps, "pending" | "onAction">) {
  const [confirm, setConfirm] = useState<"replace" | "revoke" | null>(null);
  if (!confirm) return <div className="component-example-actions">
    <button type="button" className="secondary" disabled={pending} onClick={() => setConfirm("replace")}>Byt länk</button>
    <button type="button" className="secondary" disabled={pending} onClick={() => setConfirm("revoke")}>Stäng av</button>
  </div>;

  const replace = confirm === "replace";
  return <div className="calendar-confirm" role="group" aria-labelledby="calendar-confirmation">
    <p id="calendar-confirmation">{replace
      ? "Den gamla länken slutar fungera direkt. Lägg till den nya länken i alla kalenderappar som du använder."
      : "Alla kalenderappar slutar få uppdateringar. Aktiviteter som redan har hämtats kan finnas kvar. Ta bort prenumerationen i kalenderappen också."}</p>
    <div className="component-example-actions">
      <button type="button" className="secondary" autoFocus onClick={() => setConfirm(null)}>Avbryt</button>
      <button type="button" className="danger" disabled={pending} aria-describedby="calendar-confirmation" onClick={() => {
        setConfirm(null);
        onAction(confirm);
      }}>{replace ? "Bekräfta byte" : "Bekräfta avstängning"}</button>
    </div>
  </div>;
}

const statusMessages: Partial<Record<CalendarSubscription["status"], string>> = {
  loading: "Hämtar kalenderinställningen…",
  revoked: "Kalenderlänken är avstängd.",
  created: "Kopiera länken nu. Den visas bara den här gången och kan användas i flera kalenderappar.",
  active: "Din kalenderlänk är aktiv. Länken visas bara när den skapas. Välj Byt länk om du behöver en ny.",
  conflict: "En kalenderlänk har redan skapats. Den befintliga länken gäller fortfarande.",
};

export function CalendarSubscriptionView({ subscription, pending, onAction }: SettingsProps) {
  const { status } = subscription;
  const active = status === "active" || status === "created" || status === "conflict";

  return <section id="calendar" className="form-section calendar-settings" aria-labelledby="calendar-title" tabIndex={-1}>
    <h2 id="calendar-title">Prenumerera på kalender</h2>
    <p>Se dina och dina barns pågående och kommande lagaktiviteter i din kalenderapp. Svara på kallelser i Förena.</p>
    <p className="form-help" id="calendar-privacy"><strong>Håll länken privat.</strong> Alla som har länken kan läsa kalendern utan att logga in.</p>
    <div role="status">{pending ? "Uppdaterar kalenderlänken…" : statusMessages[status]}</div>
    {status === "unauthorized" && <p className="auth-error" role="alert">Din inloggning har ändrats. Ladda om sidan och kontrollera att du är inloggad på rätt konto.</p>}
    {status === "error" && <>
      <p className="auth-error" role="alert">Det gick inte att bekräfta kalenderinställningen. Försök igen för att se om länken är aktiv.</p>
      <button type="button" className="secondary" disabled={pending} onClick={() => onAction("status")}>Försök igen</button>
    </>}
    {(status === "inactive" || status === "revoked") &&
      <button type="button" className="primary" aria-describedby="calendar-privacy" disabled={pending} onClick={() => onAction("create")}>Skapa kalenderlänk</button>}
    {subscription.status === "created" && !pending &&
      <CopyAddress address={subscription.url} label="Privat kalenderlänk" copyLabel="Kopiera kalenderlänken" />}
    {active && <ManageCalendarLink pending={pending} onAction={onAction} />}
    <CalendarInstructions />
  </section>;
}

export function CalendarSubscriptionSettings({ accountId }: { accountId: string }) {
  const [subscription, setSubscription] = useState<CalendarSubscription>({ status: "loading" });
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    requestCalendarSubscription(accountId, "status", controller.signal).then(result => {
      if (!controller.signal.aborted) setSubscription(result);
    });
    return () => controller.abort();
  }, [accountId]);

  async function update(action: CalendarAction) {
    setPending(true);
    const result = await requestCalendarSubscription(accountId, action);
    setSubscription(result);
    setPending(false);
  }

  return <CalendarSubscriptionView subscription={subscription} pending={pending} onAction={update} />;
}
