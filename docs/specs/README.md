# Featurespecar

Här sparas krav, avgränsningar och beslut som intervjuats fram enligt
[arbetssättet i AGENTS.md](../../AGENTS.md#grilla-fram-en-featurespec-före-implementation).

- En fil per feature: `docs/specs/<feature-slug>.md`, med ett kort, beskrivande
  namn i gemener och bindestreck. Återanvänd filen vid fortsatt arbete.
- Utgå från [_template.md](_template.md). Anpassa detaljnivån; markera irrelevanta
  avsnitt med en kort motivering i stället för att hitta på krav.
- Spara svar och beslut efter varje besvarad intervjuomgång. Ett avbrutet samtal
  ska kunna återupptas från filens beslut och öppna frågor.
- `Utkast` betyder pågående intervju eller återstående blockerande frågor.
  `Redo` betyder att användaren bekräftat sammanfattningen och att blockerande
  frågor är lösta. Statusen säger inget om vad som har implementerats.
- Krav får stabila ID:n (`K-001`), acceptanskriterier (`AK-001`) hänvisar till
  kraven. Även krav på vad systemet aldrig får göra ska kunna verifieras.
- Håll bekräftade beslut, förslag och öppna frågor åtskilda. En rekommendation
  blir ett beslut först när användaren accepterar den.
- Länka till berörda arkitektur- och domändokument. Om ett överenskommet beslut
  ändrar en gemensam princip ska även dess ordinarie dokument uppdateras.

Det behövs inget extra kommando för att spara specen. Exempel på beställning:

> Grilla mig om en funktion för väntelista till aktiviteter och spara specen.

Agenten läser då befintligt stöd, ställer frågor i omgångar och uppdaterar specen
under samtalet. Implementation är ett separat steg som kan beställas samtidigt
eller senare.

## Skills i repot

- [grill-me](../../.agents/skills/grill-me/SKILL.md) innehåller hela intervjuflödet
  och instruktionerna för löpande specsparande. Den är anpassad från Matt Pococks
  grill-me/grilling och behöver inga andra installerade skills.
- [implement-spec](../../.agents/skills/implement-spec/SKILL.md) läser en färdig
  spec, genomför kraven och redovisar implementation och verifiering mot dess
  acceptanskriterier.

Skills ligger under `.agents/skills/<namn>/SKILL.md` och hänvisas även från
`AGENTS.md`. De kan användas med naturliga beställningar eller genom att
uttryckligen ange `$grill-me` respektive `$implement-spec` i Codex. En klient
kan behöva en ny session för att upptäcka nyss tillagda skills; hänvisningarna
i `AGENTS.md` kan läsas direkt från filerna.

Exempel på implementation:

> Implementera `docs/specs/hantera-trupp.md` och skapa en PR mot `main`.

## Historiskt underlag

Förena kör Next.js och Supabase. Vissa specar bevarar intervjusvar,
krav och verifieringsresultat från den avvecklade Kotlin-servern och
Vite-klienten. Dessa resultat gäller bara den version som då provades.
Kontrollera dagens stöd mot [arkitekturen](../architecture.md), koden
och testerna innan du bedömer vilka krav som återstår.

## Sparade specar

- [Erbjud platser till andra lag](aktivitetsplatser-mellan-lag.md) – Redo, godkänd spec för platser per aktivitet, AI-stöd för urval och policyer, gemensamma regler för svarstid och MCP-verktyg.
- [Rotationsträning – planering, kallelser och uppföljning](rotationstraning.md) – Redo, implementerat och lokalt verifierat för rotationsperioder, veckofördelning, familjebyten, kallelser, närvaro och ledarens veckovy.

- [Spelarutvärdering och lagindelning](spelarutvardering-och-lagindelning.md) – Redo, godkänd spec för capabilitystyrda mätpunkter, förmåge-/utvecklingsmedelvärden, gruppförslag och serverbeskrivna läsvyer.
- [Generell UI – påminnelse om ny frontendversion](generell-ui.md) – Utkast, stängbar versionspopup och påminnelse efter en timme.
- [Web-push som aviseringskanal](web-push.md) – Redo, godkänd spec för kanalordning, enhetsflöden, notisinnehåll och leveransregler.
- [MCP-koppling](mcp-koppling.md) – Redo, godkänd spec för ChatGPT-anslutning, läsåtkomst och aktivitetsskapande med bekräftelse.
- [Mitt konto](mitt-konto.md) – Redo, godkänd spec för profil, barnkopplingar, följaråtkomst, kontosäkerhet och kontolivscykel.
- [Publik klubbsida – information, nyheter och ansökningsformulär](publik-klubbsida.md) – Redo, godkänd spec för klubbidentitet, domäner, nyheter och ansökningar till lag, fotbollsskola och läger.
- [Administration – klubbstruktur, roller och inbjudningar](administration.md) – Redo, godkänd spec för struktur, administratörsroller, behörighetsprofiler och inbjudningar.
- [Arbetspass och bemanning](arbetspass-och-bemanning.md) – Redo, godkänd spec för bokning, tilldelning och rättvis fördelning av arbetspass.
- [Skapa och redigera aktiviteter](hantera-aktiviteter.md) – Redo, inklusive godkänd livscykel enligt issue #141.
- [Discipliner – gemensam modell och utökningsarkitektur](discipliner.md) – Redo.
- [Fotboll – migrering, spelaregenskaper och matchuppföljning](fotboll.md) – Redo.
- [Telegram-boten](telegram-bot.md) – Redo.
- [Närvaropåminnelse via Telegram](telegram-narvaropaminnelse.md) – Utkast, bekräftade mottagar- och påminnelseregler med återstående avgränsningar.
- [Närvaroregistrering](narvaroregistrering.md) – Redo.
- [AI-assistenten](ai-assistent.md) – Redo.
- [Lagmedlemmar – hantera trupp och medlemsansökningar](hantera-trupp.md) – Redo.
- [Kalender-vyn – historik, filter och dagens datum](kalender-vy.md) – Redo.
