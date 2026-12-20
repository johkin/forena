"use client";

import { useState } from "react";
import type { CalendarAction, CalendarSubscription } from "@/lib/calendar-subscription-client";
import { CalendarProfileLink, CalendarSubscriptionView } from "./calendar-subscription-settings";

const examples: { label: string; subscription: CalendarSubscription; pending?: boolean }[] = [
  { label: "Ingen länk", subscription: { status: "inactive" } },
  { label: "Aktiv länk", subscription: { status: "active" } },
  { label: "Ny länk", subscription: { status: "created", url: "https://example.invalid/api/me/calendar.ics?token=exempel" } },
  { label: "Avstängd", subscription: { status: "revoked" } },
  { label: "Laddar", subscription: { status: "loading" } },
  { label: "Sparar", subscription: { status: "inactive" }, pending: true },
  { label: "Länk skapad i annan flik", subscription: { status: "conflict" } },
  { label: "Inloggning ändrad", subscription: { status: "unauthorized" } },
  { label: "Fel", subscription: { status: "error" } },
];

export function CalendarSubscriptionExamples() {
  const [example, setExample] = useState(examples[0]);
  const [version, setVersion] = useState(0);

  function simulate(action: CalendarAction) {
    const status = action === "status" ? "inactive" : action === "revoke" ? "revoked" : "created";
    const next = examples.find(item => item.subscription.status === status);
    if (next) setExample(next);
    if (status === "created") setVersion(current => current + 1);
  }

  return <section id="calendar-example">
    <h2>Kalender i profilen</h2>
    <label>Exempel på kalenderlänk
      <select value={example.label} onChange={event => {
        const selected = examples.find(item => item.label === event.target.value);
        if (selected) setExample(selected);
      }}>
        {examples.map(item => <option key={item.label}>{item.label}</option>)}
      </select>
    </label>
    <div className="profile-organizations"><CalendarProfileLink /></div>
    <CalendarSubscriptionView key={example.label + version} pending={Boolean(example.pending)} onAction={simulate}
      subscription={example.subscription.status === "created"
        ? { ...example.subscription, url: example.subscription.url + version }
        : example.subscription} />
  </section>;
}
