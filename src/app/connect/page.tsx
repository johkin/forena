import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { CopyAddress } from "@/components/copy-address";
import { createClient } from "@/lib/supabase/server";
import { getRuntime, oauthUnavailable } from "@/lib/chatgpt/runtime.mjs";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Anslut AI | Förena" };

export default async function ConnectPage() {
  const runtime = getRuntime();
  const address = runtime && runtime.origin + "/api/mcp";
  const user = runtime
    ? (await (await createClient()).auth.getUser()).data.user
    : null;

  return <AppShell accountEmail={user?.email} loginHref="/login?next=%2Fconnect">
    <main className="application-page connection-page">
      <section className="application-card connection-card">
        <p className="eyebrow">Integrationer</p>
        <h1>Anslut AI</h1>
        <p>Använd Förena från en AI-tjänst som stöder MCP. Anslutningen följer dina behörigheter i föreningen och laget.</p>
        <div className="connection-content">
          <section className="form-section" aria-labelledby="connection-address-heading">
            <h2 id="connection-address-heading">Serveradress</h2>
            <p>För att dela medlemsnamn väljer du ett lag när du ger samtycke.</p>
            {address ? <CopyAddress address={address} /> : <p>Serveradressen är inte tillgänglig.</p>}
          </section>
          {address && <section className="form-section">
            <h2>Mina lag</h2>
            <p>Skapa en separat anslutning för att visa din laglista. Godkänn lagöversikten utan att välja ett lag.</p>
            <CopyAddress address={address + "/teams"} label="MCP-adress för Mina lag" />
          </section>}
          <section className="connection-note" aria-labelledby="connection-chatgpt-heading">
            <h2 id="connection-chatgpt-heading">ChatGPT</h2>
            <p>{address ? "Välj OAuth och dynamisk klientregistrering (DCR). Lämna klient-ID och klienthemlighet tomma." : oauthUnavailable}</p>
          </section>
          <section className="form-section" aria-labelledby="connection-steps-heading">
            <h2 id="connection-steps-heading">Anslut för medlemsnamn</h2>
            <ol className="connection-steps">
              <li>Kopiera MCP-adressen ovan.</li>
              <li>Lägg till en MCP-server i din klient och klistra in adressen. Välj Streamable HTTP om klienten frågar efter anslutningstyp.</li>
              <li>Logga in i Förena, kontrollera mottagarens returadress och välj laget vars medlemsnamn du vill dela.</li>
            </ol>
            <p>Klienten kan läsa medlemmarnas visningsnamn i det valda laget.</p>
            <p><a href="https://github.com/johkin/forena/blob/main/docs/mcp.md">Teknisk anslutningsguide och klientexempel</a></p>
          </section>
        </div>
      </section>
    </main>
  </AppShell>;
}
