# Anslut ChatGPT eller Claude till Förena

För ChatGPT på `forena-johkin.vercel.app` används [anvisningarna för den
befintliga Next-installationen på Vercel](#den-befintliga-next-installationen-på-vercel).

För lokala protokollprov av **DCR med Supabase-webbinloggning** finns en separat,
avstängd testvärd för ett syntetiskt lag. Där kan ChatGPT efter samtycke läsa
de syntetiska lagmedlemmarnas visningsnamn. [Konfiguration och anslutningsprov för testvärden](../tools/mcp-issuer/README.md#separat-testvärd-för-chatgpt).

AI-klienten hämtar uppgifter med det Förena-konto som användaren loggar in med.
Förena behöver ingen OpenAI-nyckel eller egen AI-modell för anslutningen.
Granska klientens returadress och godkänn bara de behörigheter som behövs.
Uppgifter som hämtas lämnas till den anslutna AI-tjänsten.

Servern kontrollerar kontots aktuella åtkomst vid varje anrop.
Aktivitetsändringar kräver godkännande i Förena. Intern närvaro kan sparas
direkt efter uttrycklig begäran med särskild skrivbehörighet. Se
[MCP-dokumentationen](mcp.md) för verktyg och behörigheter. Prova
anslutningen med syntetiska data innan medlemsuppgifter används.

## Anslut i ChatGPT

Du behöver ett Förena-konto, installationens publika MCP-adress och ett
ChatGPT-konto eller en arbetsyta som tillåter egna MCP-anslutningar. Klienten
registrerar sig automatiskt genom Dynamic Client Registration, DCR. Klienten
hanterar callback, klient-id och eventuell klienthemlighet automatiskt.
Om Förena redan är tillgängligt som en godkänd plugin i arbetsytan kan du
installera den och gå direkt till inloggningen.

1. Öppna ChatGPT i webbläsaren och välj rätt arbetsyta. Gå till **Plugins**,
   välj **+ → Add custom MCP server** och ange namnet **Förena**.
2. Ange installationens adress under **Connection**, exempelvis
   `https://forena.example/api/mcp`. Byt exempeladressen mot er riktiga adress.
3. Välj **OAuth**. Om formuläret visar ett val för klientregistrering, välj
   **DCR** eller automatisk registrering. Förena annonserar registreringsadressen
   genom OAuth-discovery. CIMD stöds ännu inte.
4. Granska ChatGPT:s varning och välj **Create as a plugin**. När
   inloggningen öppnas loggar du in på Förena, väljer behörigheter och godkänner
   anslutningen. Granska sedan verktygslistan och installera pluginen.
5. Starta en ny konversation, skriv **@** och välj **Förena**. Med behörigheten
   **Läs** (`user.read`) kan du be ChatGPT visa dina lag i Förena.

Menytexter kan skilja sig mellan konton. I den äldre appvyn används
**Settings → Apps → Create**, följt av **Scan Tools** och **Create**.
OpenAI beskriver aktuell navigation och åtkomstkrav i
[sin anslutningsguide](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).
OAuth och DCR beskrivs i [OpenAI:s autentiseringsguide](https://developers.openai.com/plugins/build/auth).

## Anslut i Claude och andra klienter

I Claude öppnar du **Customize → Connectors** och lägger till en egen anslutning
med samma MCP-adress. Välj OAuth-inloggning och **Register automatically** under
**OAuth client**. Följ inloggningen till Förena och granska behörigheterna.
I en Team- eller Enterprise-arbetsyta behöver en behörig administratör först lägga
till anslutningen. Se [Anthropics guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

Samma server kan användas av andra klienter som stöder Streamable HTTP och
OAuth med DCR. Varje klient får en separat OAuth-identitet och
användarens Förena-konto bestämmer dataåtkomsten. En egen app som använder
[Claude API:s MCP-connector](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector#authentication)
behöver själv sköta OAuth-inloggning och tokenförnyelse.

## Felsökning

| Problem | Kontrollera eller gör så här |
| --- | --- |
| Meny för egen MCP-server saknas | Kontrollera ChatGPT-plan och arbetsytans behörighet att skapa egna MCP-anslutningar. |
| Servern kan inte nås | Kontrollera publik HTTPS, routing och att discovery ger JSON. En webbinloggning som fungerar lokalt visar inte att ChatGPT når servern. |
| `invalid_client` eller fel returadress | Jämför klient-id, hemlighet, auth-metod och exakt callback med den registrerade klienten. |
| Registreringen misslyckas | Välj DCR och kontrollera att discovery annonserar en registreringsadress. |
| HTTP 429 vid registrering | Respektera `Retry-After` och återanvänd klientens registrering. |
| Samtyckesförfrågan är ogiltig eller har gått ut | Starta anslutningen igen från ChatGPT. |
| HTTP 401 eller anslutningen upphör | Kontrollera samtycke och tokenförnyelse. Auktorisera på nytt om webbens session har löpt ut. |
| Verktygslista eller argument verkar inaktuella | Uppdatera anslutningens verktygsdefinitioner i ChatGPT och jämför med serverns aktuella katalog. |

## Den befintliga Next-installationen på Vercel

Installationens MCP-adress är `https://forena-johkin.vercel.app/api/mcp`. Här avser
Vercel Production den befintliga testinstallationen. `tools/list` annonserar bara `search_tools`, `call_tool` och `stage_tool`. Verksamhetsoperationerna, exempelvis `list_my_teams`, hittas med `search_tools` utifrån nuvarande samtycke och behörigheter.

1. Användaren loggar in via Supabase. I samtyckesdialogen väljer användaren behörigheter. Förena kontrollerar aktivt medlemskap och `team.view` när klienten ber om ett lags medlemsnamn.
2. Behåll den redan applicerade migrationen `20261204000000_chatgpt_oauth.sql`.
   Kör sedan `20261204010000_chatgpt_oauth_rpc.sql` med ordinarie migrationsflöde.
   Den behåller posterna och rensningsjobbet, skapar en PostgREST-funktion i
   `public` och spärrar direktinloggning för den tidigare databasrollen.
   Håll `mcp_private` utanför PostgREST:s exponerade scheman.
3. Skapa anslutningskonfigurationen i ChatGPT för den exakta MCP-adressen,
   välj OAuth och automatisk klientregistrering. Klienten registrerar sina egna HTTPS-returadresser.
   Användaren granskar den aktuella returadressen innan den delar namn.
   DCR styrker inte klientägarens identitet.
4. Ställ in följande i projektets hemlighets- och miljöinställningar för
   Vercel Production. Använd Node 24 och den vanliga Next-byggprocessen.

| Inställning | Källa eller värde |
| --- | --- |
| `SITE_URL` | `https://forena-johkin.vercel.app` |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Befintliga webbappens HTTPS-projekt och publicerbara nyckel |
| `SUPABASE_SECRET_KEY` | Befintlig serverhemlighet av typen `sb_secret_…` från samma projekt. Använd endast på servern. |
| `FORENA_CHATGPT_JWKS` | Privat JWKS-objekt med beständig RSA-signeringsnyckel, minst 2048 bitar, unikt kid och alg RS256 |
| `FORENA_CHATGPT_COOKIE_KEYS` | JSON-lista med beständiga slumpmässiga hemligheter, minst 32 byte entropi per nyckel |

Next anropar `public.mcp_oauth_store` via projektets vanliga HTTPS-API med
verifierad TLS. Funktionen kan användas av `service_role` och ägs av
`forena_mcp_oauth` (NOLOGIN). Ägaren har USAGE på `mcp_private`, CRUD på
`mcp_private.records` under RLS och EXECUTE på den privata anropsbegränsaren.
`anon` och `authenticated` saknar EXECUTE. Inga direkta tabellrättigheter har
lagts till för `service_role`.

Den isolerade serverklienten används endast för detta RPC. Själva
projektets hemliga API-nyckel har fortfarande service-rollens bredare
rättigheter, inklusive möjlighet att kringgå verksamhetsdatas RLS om nyckeln
läcker. Förvara och rotera den som övriga serverhemligheter. En separat
PostgREST-roll med eget JWT skulle kräva separat betrodd utfärdning och
rotation. Denna installation använder projektets befintliga servernyckel.
Samtyckessidan, medlemskontrollen och verktyget använder användarens egen
Supabase-session och RLS.

Verifiera efter migrationen och före leverans med en läsning av ett obefintligt
klient-ID från en betrodd serverterminal med samma miljö som Vercel:

```sh
node --input-type=module <<'JS'
import { randomBytes } from 'node:crypto';
import { openStore } from './src/lib/chatgpt/store.mjs';
const Store = openStore(process.env.NEXT_PUBLIC_SUPABASE_URL, randomBytes(32).toString('hex'));
if (await new Store('Client').find('driftkontroll') !== undefined) throw new Error('Oväntat svar');
console.log('OAuth-lagring via HTTPS verifierad');
JS
```

Vid övergång från direktanslutning, samordna migration och leverans eftersom
NOLOGIN stoppar nya anslutningar från äldre versioner. Avsluta kvarvarande
gamla databassessioner och ta bort tidigare pooler-URL, lösenord och DB-CA från
Vercel. Ingen ny databasanslutning från Next behövs. Behåll signeringsnycklar
och cookie-nycklar. Vid uppgradering från #280 behöver äldre pilotklienter
registreras på nytt och användaren lämna nytt samtycke.

Generera nycklar i en betrodd miljö och lägg dem direkt i hemlighetshanteringen.
Vid normal nyckelrotation läggs den nya nyckeln först och den tidigare behålls
under utestående tokens respektive cookies livstid. Utfärdaren tillåter fyra registreringsanrop per timme och 60 auktoriseringsanrop per minut
per källnät (IPv4-adress eller IPv6-/64). Vercels ingress anger adressen.
Postgres får ett nycklat hashvärde. Vid HTTP 429 anger Retry-After väntetiden.
[Dokumentation om Vercels ingresshuvuden](https://vercel.com/docs/headers/request-headers).
Dynamiska klientregistreringar löper ut efter 30 dagar. Skapa då en ny anslutning med DCR.
Distribuera inställningarna med projektets ordinarie godkända leveransflöde.

På `/connect` visas samma kanoniska MCP-adress. Välj DCR i ChatGPT.
Kontrollera att båda discovery-dokumenten har samma issuer och
`authorization_response_iss_parameter_supported: true`. Vid både godkännande
och avslag ska callbackens `iss` vara exakt den issuer som klienten sparade.
Klienten skickar den publicerade resursadressen i kod- och tokenanropen.
[OpenAI:s autentiseringsguide](https://developers.openai.com/plugins/build/auth)
och [MCP:s auktoriseringsspecifikation](https://modelcontextprotocol.io/specification/latest/basic/authorization).

Efter leverans ska resursmetadata visa exakt MCP-adress och de läsbehörigheter som installationen stöder.
Verifiera webbinloggning, lagval, samtycke, verktygslista och visningsnamn
från den faktiska ChatGPT-konfigurationen. JWT gäller i fem minuter.
Refresh roteras och kräver fortsatt giltig samtyckesbindning. Bindningen lagrar
endast webbens befintliga access-token och löper ut senast med denna.
Därefter behövs ny webbauktorisering. Verktyget använder webbidentitetens RLS.

MCP-rutterna ingår alltid i Next. Saknade eller ogiltiga OAuth-inställningar ger
HTTP 503 på API- och discovery-rutterna. På `/connect` visas ett felmeddelande.
Bygget och övriga appen kan köras utan utfärdarens inställningar. Ingen äldre
verktygskatalog eller Supabase-bearer används som reservväg.
Vid akut avstängning kan driftansvarig återkalla service-rollens EXECUTE på
`public.mcp_oauth_store(text,text,text,text,jsonb,integer)`. Återställ samma
smala funktionsrättighet efter åtgärd. Hantera befintliga samtycken och
registreringar enligt driftens återkallelserutin.
En pg_cron-körning rensar utgångna poster var tionde minut.

OAuth-biblioteket tar Nodes IncomingMessage och ServerResponse. Next Pages API
ger det gränssnittet med avstängd body-parser. App Router hanterar fortfarande
MCP med SDK 2.4.0 och visar samtyckeskomponenten. Om denna kombination inte
fungerar i den publicerade runtimen, återställ den tidigare granskade leveransen.

För lokalt webbläsarprov, använd repoets disponibla Supabase-seed med
`tools/mcp-issuer/smoke-team.sql`, migrerad lokal Supabase och dess PostgREST. Använd lokala testnycklar,
`SITE_URL=https://127.0.0.1:44433`, lokal Supabase via
`https://127.0.0.1:44434` och två lokala klientreturer på `https://localhost:44435`.
Bygg Next med dessa webbinställningar och starta på 127.0.0.1:43005. Kör
testpaketets TLS-proxy med `FORENA_SMOKE_TARGET=next NODE_ENV=test` enligt
[den lokala provguiden](../tools/mcp-issuer/README.md). Kör därefter
`FORENA_SMOKE_TARGET=next node tools/mcp-issuer/preview-smoke.mjs --matrix` med lokalt certifikat betrott i
Node. Det använder Chromium, verkligt lösenordsformulär, avböjt och beviljat
samtycke, kodväxling, refresh och verktygsanrop. Ingen separat utfärdarprocess
behövs för detta prov. Kör även `node tools/mcp-issuer/store-smoke.mjs` för
roller, samtidig konsumtion, anropsgränser och familjeåterkallelse.

### Mina lag i ChatGPT (Next)

Använd en plugin med OAuth och automatisk klientregistrering till
`https://forena-johkin.vercel.app/api/mcp`. Uppdatera verktygskatalogen i
ChatGPT efter leverans. En anslutning till den avvecklade adressen
`/api/mcp/teams` behöver bytas tillbaka till `/api/mcp` och auktoriseras igen.

- Välj **Läs** (`user.read`) för laglista, lagöversikt, medlemsnamn, truppsignaler, kalender och aktivitetstyper. Medlemskap och behörighet i det valda laget kontrolleras vid anropet.
- Välj **Ändra** (`user.write`) för att förbereda aktivitetsändringar. Valet är avmarkerat från början och kan godkännas separat. Användaren granskar förslaget i Förena före genomförande.
- Kallelsestatistik, namngivna kallelsesvar, intern närvaro och administrativ klubbstart kräver sina egna samtycken.

Återanslut befintliga kopplingar och lämna nytt samtycke. Registrera om klienten via DCR om dess tidigare registrering endast omfattar utfasade scopes. Tidigare godkännanden ger ingen åtkomst vid anrop eller tokenförnyelse. Adressen är fortfarande `/api/mcp`.

### Verifiera katalogen i befintliga Förena 2 efter driftsättning

1. Öppna den befintliga anslutningen **Förena 2** och uppdatera dess
   verktygsdefinitioner en gång. Kontrollera att `search_tools`, `call_tool`
   och `stage_tool` är de enda direktverktygen.
2. Använd ett syntetiskt lag där testkontot har `team.view` och har godkänt
   `user.read` i anslutningen. Be Förena 2
   söka efter `get_team_overview` med `search_tools` för lagets id. Be den sedan
   följa träffens `callable_via` (`call_tool`) med samma namn och lag-id.
   Jämför svaret med samma testlag i Förena. Ett konto med endast äldre medlemssamtycke
   behöver återansluta. Godkänn önskat lässcope i det befintliga OAuth-flödet
   för att använda motsvarande operation.
3. Sök efter `preview_create_club` med ett vanligt testkonto. Sökningen ska vara
   tom. Med en testsystemadministratör som uttryckligen godkänt
   `clubs.setup.preview`, be om samma sökning och använd `stage_tool` med
   syntetiskt klubbnamn, ledig slug, sektionsnamn, giltig disciplin och tidszon.
   Kontrollera de normaliserade uppgifterna. Flödet slutar med förhandsvisningen.

Vid senare serverändringar inom dessa tre verktygs kontrakt hämtas den aktuella
operationskatalogen genom `search_tools`. Ändrade OAuth-behörigheter kräver
fortfarande samtycke.

### Kallelsestatus i Next-installationen

På `/api/mcp` ger `get_team_overview` ett `activityId` för varje visad aktivitet.
Använd det tillsammans med samma `teamId` i `get_activity_rsvp_summary`.
`rsvp.summary` ger antal kallade, ja, nej och ej svarat. `rsvp.invitees`
ger dessutom visningsnamn och svar när `include_invitees` är sant. Fortsätt
med `offset` från `nextOffset` tills värdet är null. Båda RSVP-valen börjar avmarkerade. Nya samtycken gäller även framtida
lag där användaren har aktuell `team.view` och `invitation.manage`. Lag och
aktivitet anges vid varje anrop. Äldre lagbundna samtycken kräver återanslutning. Varje sida visar aktuellt
svarsläge. Noll kallade och en nekad läsning ger olika resultat.

### Klubbstart i Next-anslutningen

Som systemadministratör kan du i OAuth godkänna `clubs.setup.status` och
`clubs.setup.preview` var för sig. Båda är från början avmarkerade.
Be till exempel om startstatus för en publik klubbslug, eller om en
förhandsvisning med klubbnamn, slug, sektionsnamn, disciplinnyckel och tidszon.
Förhandsvisningen sparar ingenting och skickar ingen inbjudan.
Om du redan har anslutit Förena kan du behöva godkänna nya behörigheter och
uppdatera verktygslistan i klienten. Förena prövar din aktuella roll vid anropet.

### Aktiviteter, närvaro och skills

Peka den befintliga Förena-anslutningen på samma Next-adress. Begär endast de
nya scopes som behövs i [operationskatalogen](mcp.md#aktiviteter-och-intern-närvaro)
och godkänn dem i Förena. Om den tidigare DCR-registreringen saknar dem behöver
klienten registrera de önskade scopen och begära nytt samtycke. En förnyad
token behåller sitt tidigare val.

Förena serverar två arbetsinstruktioner genom den anslutna MCP-servern.
Du kan till exempel be ChatGPT att hämta Förenas skill för närvaro.
Via `search_tools` med `{"query":"skill"}` hittar klienten
`get_workflow_skill`. Anropa den via `call_tool`:

```json
{"name":"get_workflow_skill","arguments":{"skill":"forena-narvaro"}}
```

Använd `forena-aktiviteter` för kalendern. Båda anropen hämtar läsbar Markdown.
Aktivitets- och närvarooperationerna kontrollerar sina egna samtycken och roller.

Efter OAuth kan en klient med MCP-revision 2026-07-28 upptäcka
`io.modelcontextprotocol/skills` i `server/discover`, lista med `skills/list`,
hämta manifest med `skills/get` och läsa den returnerade URI:n med
`resources/read`. `resources/list` och `resources/read` fungerar även för den
äldre transporten. Varje manifest anger byteantal och SHA-256 för den
versionshanterade `SKILL.md` som Förena skickar. Källorna följer med i
Next-bygget av `/api/mcp`.

MCP:s klientmatris anger partiellt stöd i ChatGPT. Värdklienten bestämmer hur
en läst skill får aktiveras. Protokolltesterna verifierar hämtning från Förena.
Aktivering i den avsedda ChatGPT-arbetsytan återstår att verifiera efter driftsättning.
[Officiell MCP Skills-specifikation](https://modelcontextprotocol.io/extensions/skills/overview)
och [klientmatris](https://modelcontextprotocol.io/extensions/client-matrix)
