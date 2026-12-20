# Förena

Förena är en öppen, AI-native plattform för föreningslivet. Målet är att samla
föreningens administration, kommunikation och vardagsarbete utan att ersätta
människorna som fattar besluten.

Projektet är i en tidig utvecklingsfas. Den första vertikala delen demonstrerar
flödet förening → lag → aktivitet → kallelse → svar.

## Kom igång

Förutsättningar:

- Node.js 22 eller senare
- Docker Desktop, Rancher Desktop, Podman eller annan Docker-kompatibel runtime

```bash
npm install
npm run db:start
cp .env.example .env.local
npm run dev
```

Öppna <http://localhost:3000>.

`npm run db:start` skriver ut URL och lokala API-nycklar. Kopiera den lokala
`Publishable key` (eller `anon key` i äldre CLI-utskrifter) till
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` i `.env.local`. Supabase Studio finns
normalt på <http://localhost:54323> och den lokala mejltestservern på
<http://localhost:54324>.

### Pushnotiser

Skapa ett VAPID-nyckelpar, till exempel med `npx web-push generate-vapid-keys`.
Lägg den publika nyckeln i `NEXT_PUBLIC_VAPID_PUBLIC_KEY` i webbappen. Workern
behöver samma nyckel som `VAPID_PUBLIC_KEY`, den privata nyckeln som
`VAPID_PRIVATE_KEY` och en kontaktadress som `VAPID_SUBJECT`. Lokalt kan
worker-värdena läggas i `supabase/functions/.env`; i produktion sätts de som
Supabase Edge Function-secrets. Den privata nyckeln får aldrig ha prefixet
`NEXT_PUBLIC_`.

Efter inloggning finns **Notiser → Aktivera pushnotiser** i sidhuvudet. Web Push
kräver HTTPS, men webbläsare tillåter även `localhost` för lokal utveckling.

Återskapa databasen och läs in `supabase/seed.sql` igen med:

```bash
npm run db:reset
```

Den lokala Supabase-stacken körs i containrar men hanteras av Supabase CLI;
projektet behöver därför ingen egen `docker-compose.yml`.

### Lokala testkonton

Efter `npm run db:reset` kan den seedade Ursvik-föreningen öppnas med:

- Lagledare: `ledare@forena.test` / `Forena-test-2026!`
- Målsman för Elsa: `malsman@forena.test` / `Forena-test-2026!`

Kontona är endast avsedda för lokal utveckling och får inte skapas i produktion.

## Personlig kalender i Next

1. Öppna **Min profil → Integrationer → Prenumerera på kalender**.
2. Välj **Skapa kalenderlänk** och kopiera länken direkt. Den visas bara när den
   skapas. Alla som har länken kan läsa kalendern utan att logga in.
3. I Google Kalender på datorn väljer du **+** vid **Andra kalendrar** och
   sedan **Från webbadress**. Klistra in länken och välj **Lägg till kalender**.
   På profilsidan finns även instruktioner för Apple Kalender och Outlook.

Prenumerationen visar dina och dina barns pågående och kommande lagaktiviteter.
Svara på kallelser i Förena. Kalenderappen styr hur ofta den hämtar ändringar.
En importerad fil ger bara en ögonblicksbild.

**Byt länk** gör den gamla länken ogiltig. Lägg till den nya länken i varje
kalenderapp du använder. **Stäng av** stoppar alla framtida hämtningar.
Ta även bort prenumerationen i kalenderappen för att rensa hämtade uppgifter.

### Kalender-API

Som inloggad kan du hämta en ögonblicksbild via `GET /api/me/calendar.ics`.
Följande anrop hanterar en löpande prenumeration.

| Anrop | Resultat |
| --- | --- |
| `GET /api/me/calendar/subscription` | Visar enbart om kontot har en länk i JSON-fältet `active`. |
| `POST /api/me/calendar/subscription` | Skapar en privat länk i JSON-fältet `url`. En tidigare länk upphör att gälla. Med `If-None-Match: *` behålls en befintlig länk och anropet ger 409. |
| `DELETE /api/me/calendar/subscription` | Återkallar länken och ger 204 vid lyckat anrop. |

Se [urval och status](docs/architecture.md#personlig-icalendar-i-next)
och [serverinställningar](docs/security-architecture.md#privata-kalenderlänkar-i-next).

## Kommandon

```bash
npm run dev       # lokal utvecklingsserver
npm run build     # produktionsbygge
npm run lint      # statisk kodkontroll
npm test          # domäntester
npm run typecheck # TypeScript utan emit
npm run db:start  # starta lokal Postgres, Auth, Storage och Studio
npm run db:stop   # stoppa den lokala Supabase-stacken
npm run db:status # visa lokala URL:er och nycklar
npm run db:reset  # kör om migrationer och seeddata
npm run db:types  # generera TypeScript-typer från lokalt schema
```

### Webbläsarprov

Kör `npm run build` och starta sedan Next med `npm start`. Kör följande i en
annan terminal från reporoten för att testa komponenterna med exempeldata i
Chromium på mobil- och skrivbordsbredder.

```bash
npx playwright install chromium
(set -e; for test in scripts/browser/*-browser.mjs; do node "$test"; done)
```

Testerna använder `http://127.0.0.1:3000`. Ange `FORENA_BROWSER_BASE_URL` om
Next körs på en annan lokal port.

## Databas

Databasschemat versionshanteras i `supabase/migrations`. Den första migrationen
skapar föreningar, lag, personer, vårdnadshavare, medlemskap, aktiviteter,
kallelser, push-prenumerationer, notifieringsutkö och revisionslogg.

Row Level Security är aktiverat för samtliga tabeller. Läsning och skrivning
avgränsas till användarens föreningar och roll. Seedfilen innehåller en fristående
demoförening och används tills registreringsflödet kopplas till gränssnittet.

## Driftsättning

[Deploy production](.github/workflows/deploy-production.yml) hanterar
Next-appen på Vercel och Supabase. Vercels egen Git-integration är avstängd.
För att [ansluta ChatGPT eller Claude till Förena via MCP](docs/mcp-chatgpt.md)
behövs dessutom OAuth-konfiguration.

GitHub Actions väljer app- och databaskontroller utifrån ändrade filer.
Appjobbet kör tester, typkontroll, lint, produktionsbygge och webbläsarprov.
Databasjobbet startar en ny databas med `supabase db start`, kör säkerhetstester
och verifierar att databastyper kan genereras. Jobben kan köras parallellt
och `verify` kräver att alla valda kontroller lyckas.

Supabase Docker-images cachas inte: vid mätning tog återställning, inläsning och
databasstart 81 sekunder med varm cache jämfört med 70 sekunder utan cache.
Npm-cachen för appjobbet behålls. Vid byte av CLI-version uppdateras
`SUPABASE_CLI_VERSION` i CI.

Efter grön CI på `main` kör GitHub Actions väntande databasmigrationer och
driftsätter båda Edge-arbetarna. För Next krävs dessutom att appkontrollerna
lyckats för den aktuella versionen av `main`. Arbetsflödet bygger webbappen
från reporoten, testar `/login` och publicerar sedan versionen på Vercel.
En manuell körning av `Deploy production` från `main` uppdaterar bara databasen
och arbetarna. Håll schemaändringar kompatibla med den redan körande webbversionen.

Lägg följande secrets i GitHub-miljön `production`:

- `SUPABASE_ACCESS_TOKEN`
- `SUPABASE_DB_PASSWORD`
- `SUPABASE_PROJECT_ID`
- `VERCEL_TOKEN` för webbappen

De två Supabase-workflowen använder den officiella `supabase/setup-cli`-actionen.
Migrationerna behöver de tre Supabase-värdena. Worker-workflowet behöver endast
access token och projekt-id. Konfigurera `RESEND_API_KEY`, `RESEND_FROM_EMAIL`,
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` och `VAPID_SUBJECT` som Edge Function
secrets direkt i Supabase. De behöver inte kopieras till GitHub för en deploy.

Vercel-projektet ska dessutom ha `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` och `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
konfigurerade för Production. Serverdelen använder även `SUPABASE_SECRET_KEY`
för betrodda bootstrap-åtgärder samt `RESEND_API_KEY` och `RESEND_FROM_EMAIL`
för transaktionsmail. `RESEND_FROM_EMAIL` ska vara en avsändare på en domän
som verifierats i Resend.

För en ny installation kan `FORENA_INITIAL_SYSTEM_ADMIN_EMAIL` sättas till
e-postadressen för den första systemadministratören. Sätt den endast i den
miljö som ska bootstrapas, normalt Production. Så länge databasen saknar en
`system_admin` skapar servern idempotent en bootstrap-inbjudan och skickar
ett mail till adressen. Mailet innehåller en engångslänk; rollen aktiveras först
när mottagaren öppnar länken, loggar in med samma verifierade e-postadress och
accepterar inbjudan. När den första systemadministratören finns är databasen
source of truth och miljövariabeln kan tas bort.

Applikationen använder requestens origin för länkar i e-post och använder
Vercels `VERCEL_PROJECT_PRODUCTION_URL` som reserv. Sätt `SITE_URL` till den
canonical produktionsadressen om projektet har flera domäner eller Vercel-alias;
denna override används då för samtliga användarlänkar. Endast publika nycklar får
exponeras i webbläsaren; lägg aldrig in en secret-, service-role- eller privat
VAPID-nyckel som `NEXT_PUBLIC_*`.

### AI Gateway

Lagöversiktens första AI-funktion använder Vercel AI Gateway via Vercels OIDC,
så någon providerspecifik API-nyckel ska inte läggas i applikationen. Aktivera
AI Gateway för Vercel-projektet. I produktion sköter Vercel OIDC-token
automatiskt. För lokal utveckling hämtas en kortlivad token med:

```bash
vercel link
vercel env pull .env.local
```

Kör kommandot igen när den lokala token har gått ut. `AI_FEED_MODEL` kan användas
för att byta Gateway-modell och `AI_ENABLED=false` stänger av modellanropen utan
att ta bort den deterministiska reservprioriteringen. Tokenmängd och svarstid
sparas i `ai_generation_runs`; promptar lagras inte. Ett validerat och
personuppgiftsminimerat resultat mellanlagras i fem minuter per lag när de
underliggande signalerna är oförändrade.

Lagassistenten kan också skapa aktivitetsutkast åt ledare. Vid namngivna externa
evenemang använder den AI Gateways Perplexity-sökverktyg för att kontrollera
aktuella offentliga fakta. Sökningen kräver ingen extra API-nyckel, men debiteras
som webbsökning i AI Gateway. Förslaget öppnas i aktivitetsdialogen tillsammans
med källorna och måste granskas och sparas av ledaren; assistenten skriver aldrig
direkt till databasen.

## Principer

- Föreningens data är strukturerad; AI producerar validerade kommandon.
- Behörighet kontrolleras i applikationslagret, aldrig enbart i gränssnittet.
- Känsliga eller breda åtgärder kräver förhandsgranskning och godkännande.
- Viktiga förändringar ska kunna revisionsloggas.
- Plattformen byggs multi-tenant från början.

Se [docs/architecture.md](docs/architecture.md) för den första arkitekturen och
[docs/roadmap.md](docs/roadmap.md) för föreslagen ordning framåt.

## Licens

GNU Affero General Public License v3.0. Se [LICENSE](LICENSE).
