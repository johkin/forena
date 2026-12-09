# Anslut ChatGPT eller Claude till Förena

För ChatGPT på `forena-johkin.vercel.app` används [anvisningarna för den
befintliga Next-installationen på Vercel](#den-befintliga-next-installationen-på-vercel).

För lokala protokollprov av **DCR med Supabase-webbinloggning** finns en separat,
avstängd testvärd för ett syntetiskt lag. Där kan ChatGPT efter samtycke läsa
de syntetiska lagmedlemmarnas visningsnamn. [Konfiguration och anslutningsprov för testvärden](../tools/mcp-issuer/README.md#separat-testvärd-för-chatgpt).

Avsnitten fram till Vercel-anvisningarna gäller Förenas **Kotlin/Spring-server**. AI-klienten ansluter via MCP och
hämtar uppgifter med det Förena-konto som användaren loggar in med. Förena
behöver ingen OpenAI-nyckel eller egen AI-modell för anslutningen.

Instruktionerna är kontrollerade mot koden och leverantörernas dokumentation
2026-11-10. Verkliga ChatGPT- och Claude-anslutningar har ännu inte provkörts. Genomför
[anslutningsprovet](#prova-anslutningen) i avsedd testmiljö innan anslutningen
används med medlemsdata.

## Vad får AI-klienten tillgång till?

Servern erbjuder 14 läsverktyg för bland annat aktiviteter, lag, kallelsesvar,
närvaro och dokument. Även svarskommentarer och medlemsuppdrag kan ingå när
kontot har behörighet. Varje anrop kontrollerar kontots aktuella åtkomst i
Förena. Godkännandet ger inga ytterligare verksamhetsbehörigheter.

Verktygen kan bara läsa. De kan inte skapa aktiviteter, svara på kallelser eller
ändra medlemmar. Förenas assistentsamtal och assistentminnen exporteras inte.
Uppgifter som hämtas lämnas till den anslutna AI-tjänsten för att besvara frågan. Fullständig
verktygslista och resultatgränser finns i [MCP-dokumentationen](mcp.md).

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
   inloggningen öppnas: logga in på Förena, granska samtycket och välj
   **Godkänn läsåtkomst**. Granska sedan verktygslistan och installera pluginen.
5. Starta en ny konversation, skriv **@** och välj **Förena**. Prova till
   exempel: ”Visa mina kommande aktiviteter i Förena.”

Menytexter kan skilja sig mellan konton. I den äldre appvyn används
**Settings → Apps → Create**, följt av **Scan Tools** och **Create**.
OpenAI beskriver aktuell navigation och åtkomstkrav i
[sin anslutningsguide](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).
OAuth och DCR beskrivs i [OpenAI:s autentiseringsguide](https://developers.openai.com/plugins/build/auth).

Om automatisk registrering inte finns i klienten kan administratören använda
[en förregistrerad klient](#alternativ-förregistrerad-klient).

## Anslut i Claude och andra klienter

I Claude öppnar du **Customize → Connectors** och lägger till en egen anslutning
med samma MCP-adress. Välj OAuth-inloggning och **Register automatically** under
**OAuth client**. Följ inloggningen till Förena och godkänn läsåtkomsten. I en
Team- eller Enterprise-arbetsyta behöver en behörig administratör först lägga
till anslutningen. Se [Anthropics guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

Samma server kan användas av andra klienter som stöder Streamable HTTP och
OAuth med DCR eller förregistrering. Varje klient får en separat OAuth-identitet;
användarens Förena-konto bestämmer dataåtkomsten. En egen app som använder
[Claude API:s MCP-connector](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector#authentication)
behöver själv sköta OAuth-inloggning och tokenförnyelse.

## För Förena-administratören

### Publik adress och routing

Använd en publik HTTPS-installation av Kotlin-appen. Webb, OAuth och MCP använder
samma origin, exempelvis `https://forena.example`. `FORENA_WEB_ORIGIN` anger
denna adress; annars används `SITE_URL`. Ange ingen sökväg eller avslutande
snedstreck. MCP-adressen blir origin följt av `/api/mcp`.

Kontrollera att `/api/*`, `/oauth2/*` och `/.well-known/*` når backend, medan
`/login` och `/oauth/consent` når React-appen. ChatGPT kan inte nå datorns
`localhost` genom en vanlig publik anslutning. En lokal testinstallation behöver
en separat lösning för extern åtkomst och samma kanoniska origin i konfigurationen.

### Automatisk klientregistrering

Spring Security hanterar RFC 7591 på `POST /oauth2/register`. OAuth-metadata
annonserar `registration_endpoint`; klienten skickar sina callback-adresser
och får klient-id och eventuell klienthemlighet direkt. Registrering kräver
ingen inloggning och ger i sig ingen åtkomst till medlemsdata. Användaren måste
fortfarande logga in och godkänna OAuth-åtkomsten.

Registreringen tillåter endast `mcp:read`, Authorization Code och auth-metoderna
`none`, `client_secret_basic` eller `client_secret_post`. Utelämnat scope blir
`mcp:read`. PKCE med `S256` och samtycke krävs alltid. Förena registrerar
`authorization_code` och `refresh_token` för både publika klienter (`none`)
och klienter med hemlighet. Det är serverns policy även om klienten utelämnar
`grant_types` eller bara begär `authorization_code`. Registreringssvaret anger
båda grants uttryckligen. Refresh utan Authorization Code och andra granttyper
nekas.

Callback-adresser valideras vid registrering och auktorisering. Fjärr-HTTPS
matchas exakt. Lokal HTTP tillåts för `localhost`, `127.0.0.1` och `[::1]`.
Springs loopbackundantag tillåter ändrad port för IP-litteralerna med både HTTP
och HTTPS; host, schema, sökväg och övriga URI-delar måste fortfarande matcha.
För `localhost` är även porten exakt. Använd vid behov en fast callback-port
i CLI-klienter.

Endpointen har en gräns på 16 KiB JSON och högst tio callback-adresser med
sammanlagt högst 1 000 tecken inklusive lagringens separatorer. Råa kommatecken
och ogiltiga portnummer nekas; registrerade URI-strängar normaliseras inte.
Registrering begränsas av samma PostgreSQL-baserade klient-/globalbudget som
övrig autentisering, med egen klientnyckel. Den laddar eller skapar ingen
webbsession. Klientregistret gallras inte automatiskt: övervaka antalet
registreringar och hantera borttagning separat utan att radera aktiva grants.
Klientens uppgivna namn är inte en verifierad leverantörsidentitet.

Övriga anslutningsvärden hämtas normalt från discovery:

| Inställning | Värde för exempelinstallationen |
| --- | --- |
| Transport och MCP-adress | Streamable HTTP, `https://forena.example/api/mcp` |
| OAuth-flöde | Authorization Code med PKCE `S256` |
| Scope | `mcp:read` |
| Resource | Exakt `https://forena.example/api/mcp`, utan avslutande snedstreck |
| Authorization server / issuer | `https://forena.example` |
| Authorization endpoint | `https://forena.example/oauth2/authorize` |
| Token endpoint | `https://forena.example/oauth2/token` |
| Registration endpoint | `https://forena.example/oauth2/register` |
| Token endpoint auth method | DCR: `client_secret_basic`, `client_secret_post` eller `none` enligt registreringen |

Förena erbjuder OAuth utan OpenID Connect. Lägg inte till `openid`, `profile`,
`email` eller `offline_access` som scopes. Om klienten har ett OIDC-val ska det
vara avstängt. `resource` måste skickas på både authorization- och tokenanrop.
Samma värden gäller andra MCP-klienter som stöder detta OAuth-flöde.

Access-token gäller i 15 minuter. Klienter med refresh-grant får roterande
refresh-token som gäller i 24 timmar från utfärdandet. Varje lyckad förnyelse
ger en ny refresh-token med ett nytt 24-timmarsfönster och gör den gamla ogiltig.
Detta gäller även publika klienter med `none` efter Authorization Code med PKCE.
Klienten måste spara den nya tokenen och samordna förnyelsen så att samma token
inte används flera gånger. Återanvändning återkallar alla token för samma
OAuth-grant och kräver ny auktorisering. Webbsessionens livslängd är separat.
ChatGPT:s faktiska förnyelse behöver verifieras i anslutningsprovet för respektive
klient.

Befintliga MCP-klienter med PKCE uppgraderas till refresh-stöd vid
databasmigreringen. En äldre anslutning som aldrig fick en refresh-token behöver
auktoriseras igen efter uppdateringen. Samma klient-id kan återanvändas;
migreringen skapar ingen refresh-token för en redan utfärdad access-token.
Redan utfärdade token behåller sina utgångstider. Det nya 24-timmarsfönstret
gäller refresh-token som utfärdas efter uppdateringen, även vid lyckad förnyelse.

### Alternativ: förregistrerad klient

Klienter utan DCR-stöd kan fortfarande registreras av administratören. Kopiera
exakt den callback-adress som klienten visar och sätt följande variabler för
Kotlin-backend innan den startas om:

| Variabel | Värde |
| --- | --- |
| `FORENA_OAUTH_CLIENT_ID` | Ett valt klient-id, högst 100 tecken utan blanksteg |
| `FORENA_OAUTH_CLIENT_REDIRECT` | Klientens exakta callback-adress |
| `FORENA_OAUTH_CLIENT_SECRET` | Slumpad hemlighet på 32–72 UTF-8-byte, eller tomt för en publik klient |

Förregistrerade klienter använder `client_secret_basic` med hemlighet, annars
`none`. Ange värdena i klientens avsedda OAuth-fält och lägg hemligheten i driftens
hemlighetshantering. Samma klient-id med ändrad callback eller hemlighet stoppar
uppstarten. Ett nytt klient-id skapar en ny registrering, men tar inte bort den
gamla eller dess grants. Tomma variabler återkallar inte befintliga anslutningar.
Variablerna behövs inte för DCR-klienter.

### Kontrollera discovery

Byt ut exempeladressen och kontrollera de publika dokumenten:

```sh
curl --fail --silent --show-error --max-time 10 \
  https://forena.example/.well-known/oauth-authorization-server
curl --fail --silent --show-error --max-time 10 \
  https://forena.example/.well-known/oauth-protected-resource/api/mcp
```

Förvänta JSON med rätt issuer respektive resource, inte en inloggningssida eller
frontend-HTML. Resource-dokumentet ska ange installationens origin som
`authorization_servers` och `mcp:read` i `scopes_supported`. Authorization-serverns
metadata ska ange `registration_endpoint` som `<origin>/oauth2/register`.
Anrop till `/api/mcp`
utan giltig token ska däremot få HTTP 401 med `WWW-Authenticate` och en
`resource_metadata`-adress. Även initialisering och verktygslistning kräver token.

Den äldre Next/Supabase-serverns `/connect` och `FORENA_MCP_OAUTH_*`-variabler
konfigurerar inte Kotlin-servern. Spring-konfigurationen beskrivs vidare i
[autentiseringsguiden](migration/authentication.md#oauth-och-mcp).

## Prova anslutningen

Använd en testmiljö med syntetiska uppgifter. Detta manuella prov är ännu
**inte genomfört** med ChatGPT eller Claude:

- Anslut med automatisk registrering utan manuella klientvariabler eller callback.
  Logga in och godkänn läsåtkomst. Kontrollera att klienten hittar de
  14 aktuella läsverktygen från [verktygslistan](mcp.md).
- Fråga ”Visa mina kommande aktiviteter” och ”Vilka lag kan jag läsa?”. Jämför
  resultaten med samma konto i Förena. Be därefter om kallelsesvar för en aktivitet
  där kontot har relevant behörighet.
- Prova ett andra konto utan den behörigheten och ett lag utanför kontots
  åtkomst. Kontrollera att skyddade uppgifter inte lämnas ut.
- Prova igen efter att access-token gått ut efter 15 minuter. Kontrollera att
  klienten använder refresh-grant och sparar den nya refresh-tokenen. Prova
  också ny auktorisering efter mer än 24 timmar utan lyckad förnyelse.
- Koppla från i klienten och prova återanslutning. Verifiera separat att en token
  som återkallats via OAuth inte kan användas mot MCP. Utloggning från webbappen
  är inte en återkallning av alla MCP-anslutningar. Förena har ännu ingen
  användarmeny för att lista och återkalla OAuth-klienter.

Automatiska OAuth- och MCP-tester verifierar serverns flöden, men ersätter inte
detta prov med den faktiska klienten.

## Felsökning

| Problem | Kontrollera eller gör så här |
| --- | --- |
| Meny för egen MCP-server saknas | Kontrollera ChatGPT-plan och arbetsytans behörighet att skapa egna MCP-anslutningar. |
| Servern kan inte nås | Kontrollera publik HTTPS, routing och att discovery ger JSON. En webbinloggning som fungerar lokalt visar inte att ChatGPT når servern. |
| `invalid_client` eller fel returadress | Jämför klient-id, hemlighet, auth-metod och exakt callback med den registrerade klienten. |
| Registreringen misslyckas | Välj DCR, kontrollera att discovery annonserar `/oauth2/register` och att klienten begär enbart `mcp:read` och tillåtna grants/auth-metoder. CIMD stöds inte. |
| HTTP 429 vid registrering | Respektera `Retry-After`; samma klient ska återanvända sin registrering. |
| Fel scope eller resource | Använd bara `mcp:read` och exakt installationens `/api/mcp`-adress på båda OAuth-anropen. |
| Samtyckesförfrågan är ogiltig eller har gått ut | Starta anslutningen igen från ChatGPT. |
| HTTP 401 eller anslutningen upphör efter en stund | Anslut på nytt och kontrollera tokenförnyelsen och kontots status. Browsercookies och Supabase-token fungerar inte som Kotlin-MCP-token. |
| `invalid_grant` vid förnyelse | Använd den senaste refresh-tokenen inom dess 24-timmarsfönster och gör en förnyelse åt gången. Efter återanvändning eller en äldre anslutning utan refresh-token krävs ny auktorisering; nytt klient-id behövs inte. |
| `Uppgifterna kunde inte hämtas.` | Kontrollera aktuell Förena-behörighet och begärt lag eller aktivitet. Detta kan vara ett verktygsfel även om HTTP-svaret är 200. |
| Verktygslista eller argument verkar inaktuella | Uppdatera anslutningens verktygsdefinitioner i ChatGPT och jämför med serverns aktuella katalog. |
| Svaret visar bara en del av uppgifterna | Kontrollera `truncated`; för paginerad laglistning ska klienten följa `nextOffset` tills det är `null`. |

## Den befintliga Next-installationen på Vercel

Installationens MCP-adress är `https://forena-johkin.vercel.app/api/mcp`. Här avser
Vercel Production den befintliga testinstallationen. Samma ingång erbjuder `get_team_member_names`, `list_my_teams`, `get_team_overview`, `get_capability_signals` och laglistans UI-resurs.

1. Användaren loggar in via Supabase. För medlemsnamn väljer användaren ett lag. Aktivt medlemskap
   och `team.view` kontrolleras vid godkännande och verktygsanrop.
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
fungerar i den publicerade runtimen, återställ den tidigare granskade leveransen. Alternativen för separat
beslut är projektets Spring Authorization Server eller en förvaltad OAuth-issuer
med verifierat stöd för DCR, resursaudiens och Förena-samtycke.

För lokalt webbläsarprov, använd repoets disponibla Supabase-seed med
`tools/mcp-issuer/smoke-team.sql`, migrerad lokal Supabase och dess PostgREST. Använd lokala testnycklar,
`SITE_URL=https://127.0.0.1:44433`, lokal Supabase via
`https://127.0.0.1:44434` och två lokala klientreturer på `https://localhost:44435`.
Bygg Next med dessa webbinställningar och starta på 127.0.0.1:43005. Kör
testpaketets TLS-proxy med `FORENA_SMOKE_TARGET=next NODE_ENV=test` enligt
[den lokala provguiden](../tools/mcp-issuer/README.md). Kör därefter
`FORENA_SMOKE_TARGET=next node tools/mcp-issuer/preview-smoke.mjs` med lokalt certifikat betrott i
Node. Det använder Chromium, verkligt lösenordsformulär, avböjt och beviljat
samtycke, kodväxling, refresh och verktygsanrop. Ingen separat utfärdarprocess
behövs för detta prov. Kör även `node tools/mcp-issuer/store-smoke.mjs` för
roller, samtidig konsumtion, anropsgränser och familjeåterkallelse.

### Mina lag i ChatGPT (Next)

Använd en plugin med OAuth och automatisk klientregistrering till
`https://forena-johkin.vercel.app/api/mcp`. Uppdatera verktygskatalogen i
ChatGPT efter leverans. En anslutning till den avvecklade adressen
`/api/mcp/teams` behöver bytas tillbaka till `/api/mcp` och auktoriseras igen.

- Be ChatGPT ”Visa mina lag i Förena”. Med `teams.list` kan du godkänna
  laglistan utan lagval. Verktyget visar namn, klubb och sektion för lag som
  ditt konto för närvarande får läsa, inklusive framtida lag. MCP Apps-värdar
  kan visa listan i chatten. Samma resultat innehåller även text.
- Välj **Visa lagöversikt** på lagkortet eller be om översikten i samtalet.
  Med `teams.overview` godkänner du aktivitetstyper, starttider och dina
  hanteringsrättigheter för alla läsbara lag, inklusive framtida lag. Äldre
  samtycken behöver kompletteras. Klicket har verifierats i Chromium med
  komponentgalleriets lokala MCP Apps-värd vid 390 och 1280 pixlars bredd.
  Klick och omsamtycke i verklig ChatGPT återstår att verifiera.
- Be sedan om medlemsnamnen i ett syntetiskt lag. Med `teams.read` kan klienten läsa visningsnamn där du är aktiv ledare eller deltagare och har `team.view`. Begärda läsbehörigheter med minst ett tillåtet lag är förvalda. Du kan kryssa ur dem innan du godkänner. Utan godkännande beviljas ingenting.
- Lagbundna verktyg kräver ett explicit `teamId`. Saknas det avvisas anropet. Klienten kan först använda `list_my_teams` om du även godkänt `teams.list`. Nya samtycken följer aktuell behörighet även för lag som tillkommer.

En befintlig medlemsanslutning behåller sitt lag och sitt scope vid
tokenförnyelse. Laglistan kräver nytt samtycke. Om ChatGPT inte frågar efter
behörigheten, återanslut samma plugin via OAuth. Om den tidigare dynamiska
registreringen endast omfattar `teams.read`, registrera anslutningen på nytt
med DCR på samma adress. Verktygen annonserar sina egna OAuth-scopes.
Medlemsverktyget har tidigare provats i verklig ChatGPT. Automatisk
omauktorisering från en installerad plugin och laglistans rendering i ChatGPT
behöver verifieras efter godkänd leverans.
[OpenAI om autentisering](https://developers.openai.com/plugins/build/auth)
och [UI i MCP-servern](https://developers.openai.com/plugins/build/chatgpt-ui).

För `get_capability_signals` begär klienten `signals.read` och användaren
godkänner läsning i sina behöriga lag. Förena kontrollerar aktuell `team.view` och `invitation.manage` vid både samtycke
och läsning. Verktyget returnerar lag-ID och högst 25 aktiva truppsignaler
med aktivitets-ID, önskat antal, antal ja och nivå. Tidigare samtycken behåller
sina ursprungliga behörigheter även när klienten förnyar sin token.
Det lokala webbläsarprovet för verktyget körs med `FORENA_SMOKE_TARGET=next node tools/mcp-issuer/preview-smoke.mjs --signals`.

### Verifiera katalogen i befintliga Förena 2 efter driftsättning

1. Öppna den befintliga anslutningen **Förena 2** och uppdatera dess
   verktygsdefinitioner en gång. Kontrollera att `search_tools`, `call_tool`
   och `stage_tool` visas tillsammans med de tidigare direktverktygen.
2. Använd ett syntetiskt lag där testkontot har `team.view` och har godkänt
   `teams.overview` i anslutningen. Be Förena 2
   söka efter `get_team_overview` med `search_tools` för lagets id. Be den sedan
   följa träffens `callable_via` (`call_tool`) med samma namn och lag-id.
   Jämför svaret med direktverktyget. Ett konto med endast äldre medlemssamtycke
   får en tom sökträff. Godkänn önskat lässcope i det befintliga OAuth-flödet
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
aktivitet anges vid varje anrop. Äldre lagbundna samtycken behåller sin gräns. Varje sida visar aktuellt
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

Instruktionerna för [aktiviteter](../tools/forena-skills/skills/forena-aktiviteter/SKILL.md)
och [närvaro](../tools/forena-skills/skills/forena-narvaro/SKILL.md) är källan
för båda distributionssätten. Bygg från reporoten med Python 3.9 eller senare.

- **Fristående skills.** Kör `python3 tools/forena-skills/package.py /tmp/forena-skills`.
  Varje skill får en egen ZIP. I ChatGPT väljer en behörig person **Plugins →
  Skills → Add → Upload from your computer**, granskar den importerade skillen
  och väljer **Share** med avsedd arbetsyta. Användaren behöver även ansluta
  Förena via OAuth. [OpenAI om uppladdning och delning](https://help.openai.com/en/articles/20001066-skills-in-chatgpt)
- **Skills tillsammans med befintlig app.** Hämta det tekniska ID:t för rätt
  registrerade Förena-anslutning från pluginens detaljsida. Kör
  `python3 tools/forena-skills/package.py /tmp/forena-app-skillpaket --app-id "$FORENA_PLUGIN_ID"`.
  Öppna `forena.zip` och kontrollera att `.app.json` pekar på den registrerade
  appen och att båda skillfilerna finns under `skills/`. Använd paketet som
  uppdatering för den befintliga pluginens distribution. I en lokal testkälla
  packas ZIP-filen upp under en pluginmapp och registreras i testkatalogens
  marketplace. Den installerade testpluginen använder samma anslutning.
  Arbetsytans ägare hanterar distribution och åtkomst.
  [OpenAI om paketering, registrerade appar och test](https://developers.openai.com/plugins/build/plugins)
- **Verifiera i målmiljön.** I en ny chatt med syntetiska lag, prova en vecka
  på vardera sidan av ett sommartidsbyte, öppna förhandsvisningen, avbryt och
  jämför kalendern. Godkänn ett nytt förslag i Förena, öppna länken igen och
  kontrollera samma kvitto och antal aktiviteter. Rapportera en enda deltagares
  närvaro och rätta den. Kontrollera att en annan deltagares status och båda
  kallelsesvaren består. Återkalla grant och prova en väntande länk.
  Lokal paketering eller en godkänd PR publicerar inget i ChatGPT.
