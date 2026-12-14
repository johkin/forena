# MCP-server

I Kotlin-appen äger Spring AI MCP-protokollet och den stateless WebMVC-transporten
på `/api/mcp`. [Spring Authorization Server](migration/authentication.md) äger
OAuth. De 14 läsverktygen i `SharedActivityTools` och `AssistantReadTools` är
`@Tool`-annoterade och registreras genom samma `AssistantToolCatalog` för
assistentens lokala callbacks och MCP-servern. Servern behöver
ingen AI-modell eller modellleverantör; MCP-klienten står för AI:n.

För användarsteg, OAuth-konfiguration och anslutningsprov, se
[Anslut ChatGPT eller Claude till Förena](mcp-chatgpt.md). Guiden beskriver både Kotlin/Spring och Next-installationen på Vercel.

OAuth-discovery annonserar DCR på `POST /oauth2/register`. Kompatibla klienter
registrerar sin callback automatiskt och kan därefter be användaren logga in
och godkänna `mcp:read`. Förregistrerade klienter stöds också. Registrering
ger ingen verksamhetsåtkomst; varje MCP-anrop kräver fortsatt giltig token
och aktuell domänbehörighet. CIMD ingår ännu inte.

| Kotlin-verktyg | Resultat | Behörighet |
| --- | --- | --- |
| `list_my_activities` | Högst 50 minimerade aktiviteter | Personöversiktens egen/delegerade åtkomst |
| `list_teams` | Tillgängliga lag, 25 per sida | Personöversikt eller aktuell assistenthantering |
| `get_team_overview` | Lagets tidszon och högst fem kommande aktiviteter | Aktuell åtkomst till laget |
| `get_team_member_names` | Behöriga medlemmars visningsnamn | `roster.manage` |
| `get_accepted_participant_names` | Visningsnamn på dem som tackat ja | `invitation.manage` för aktivitetens faktiska lag |
| `get_team_context` | Lagets behöriga redigeringsunderlag och trupp | Aktuell lagåtkomst; redigering och trupp filtreras efter respektive behörighet |
| `get_activity_details` | Aktivitetsdetaljer och egna kallelser | Aktuell åtkomst till aktiviteten |
| `get_activity_invitations` | Högst 200 behöriga kallelsesvar med kommentarer och fullständig summering | Egna personers svar, eller `invitation.manage` för hela aktiviteten |
| `get_activity_attendance` | Aktuell närvarolista utan rapporthistorik eller extra kandidater | `attendance.manage` för aktivitetens lag |
| `get_activity_history` | Närvaro- och arbetshistorik, högst 366 dagar och 200 detaljerade poster per lista | `attendance.manage` eller `invitation.manage`; respektive del kräver sin behörighet |
| `get_assistant_documents` | Högst tio tillämpliga dokument | Aktuell klubbåtkomst och dokumentets målgrupp; lagval avgränsar klubb och sektion |
| `get_member_assignments` | Medlemsantal och högst 200 roll- och uppdragsrader | Klubb-/sektionsadministration eller `roster.manage` för valt lag |
| `get_duty_targets` | Högst 200 möjliga aktiviteter inför ett arbetspassförslag | `invitation.manage` för laget |
| `get_capability_signals` | Högst 100 aktiva verksamhetssignaler | `invitation.manage` för laget |

Begränsade listor markerar ofullständiga resultat med `truncated`.
Kallelsesummeringen omfattar alla behöriga svar även när detaljlistan begränsas;
`invitationSummaryScope` anger om underlaget gäller hela aktiviteten eller bara
synliga personer. Dokument, kommentarer, närvaro och medlemsuppdrag lämnas bara
inom samma aktuella domänbehörigheter som för assistenten. MCP exporterar inte
samtal eller assistentminnen. Inga skrivkommandon registreras; läsning av
redigeringsunderlag eller möjliga arbetspass sparar ingenting.

Servern härleder `Actor` från den verifierade transportidentiteten och för den
vidare i `ToolContext`. Identitet och serverbestämd klubb-/lagavgränsning ingår
inte i verktygens argumentscheman. Enbart `@Tool` gör inte en metod externt
tillgänglig: den gemensamma katalogen registrerar uttryckligen de två läsbönorna.
Klubbassistenten behåller dessutom sin servervalda klubb-/lagavgränsning.
MCP-klientens OAuth-samtycke beskriver den samlade läsåtkomsten; varje verktyg
kontrollerar fortfarande aktuell behörighet för de begärda uppgifterna.
Följ argumentschemat från `tools/list`: frivilliga argument, exempelvis `teamId`
för dokumentläsning, utelämnas när de inte används.

Kotlin-klienten skickar OAuth-token med scope `mcp:read` som Bearer-header,
`Content-Type: application/json` och `Accept: application/json, text/event-stream`.
Spring AI svarar med JSON utan MCP-session eller SSE-prenumeration. Ett
servletfilter begränsar anropen till 64 KiB och sätter `Cache-Control: no-store`.
MCP-SDK:ns `DefaultServerTransportSecurityValidator` kontrollerar `Origin` mot
appens konfigurerade origin. Saknad eller blank `Origin` tillåts.

## Next på Vercel

På `/connect` finns den publika anslutningsguiden. `/api/mcp` använder alltid
OAuth DCR. Samma adress erbjuder `list_my_teams` med laglistans UI-resurs
och `get_team_member_names` för det godkända laget.
API- och discovery-rutterna svarar med 503 när OAuth-konfigurationen saknas.
[Drift, verifiering och återställning](mcp-chatgpt.md#den-befintliga-next-installationen-på-vercel).

I Next kan mottagaren begära `teams.overview` separat. `get_team_overview`
kontrollerar användarsessionen och `team.view` för valt lag vid varje anrop.
Svaret omfattar lagnamn, synlig klubb och sektion, kategori och starttid för
högst tre kommande aktiviteter samt separata ja/nej för hantering av aktiviteter,
kallelser och trupp. Samtycket avser alla lag som användaren får läsa vid hämtningen.
I en MCP Apps-värd med `serverTools` öppnas översikten från lagkortet genom
`tools/call`. Verktyget kan även anropas från samtalet och ger samma uppgifter i text.

### Operationskatalog för Förena 2

På samma Next-endpoint registreras även tre fasta MCP-verktyg. När klienten
har hämtat deras definitioner kan den upptäcka nya katalogposter på servern
genom ett nytt sökanrop.

| Verktyg | Argument | Resultat |
| --- | --- | --- |
| `search_tools` | Frivilligt `query` (del av namn eller beskrivning) och `teamId` | `tools` med namn, anropsverktyg (`callable_via`), beskrivning och strikt inmatningsschema |
| `call_tool` | `name` och objektet `arguments` enligt söksvaret | Läsresultat eller kvitto för en uttrycklig intern närvarosparning |
| `stage_tool` | `name` och objektet `arguments` enligt söksvaret | Förhandsvisat innehåll för granskning |

Katalogens läsoperationer är `get_team_overview` (`teams.overview` och
`team.view`) och `get_capability_signals` (`signals.read`, `team.view` och
`invitation.manage`). Utan lagval visas läsoperationer som kan användas för
minst ett behörigt lag. Med `teamId` gäller sökningen det lagets rättigheter.
Ett äldre lagbundet samtycke söks och används bara inom det godkända laget.
Läsanrop kräver alltid ett explicit lag-id. Varje begäran verifierar token och
den lagrade samtyckesbindningen. Upptäckt och läsning använder den inloggades
Supabase-session och aktuella behörigheter. Ett sparat söksvar ger ingen åtkomst.

`stage_tool` erbjuder `preview_create_club` efter uttryckligt samtycke till
`clubs.setup.preview` och aktuell systemadminroll. Verktyget validerar samma
indata, läser disciplinen och kontrollerar adressen på samma sätt som
direktverktyget. Svaret gäller vid lästillfället. Ingen reservation, köpost,
inbjudan eller notis skapas.

#### Aktiviteter och intern närvaro

Alla operationer nedan använder samma `/api/mcp`. Sök med ett verifierat `teamId`
och följ katalogpostens schema. De fyra nya behörigheterna väljs aktivt i
OAuth-dialogen och lagras med exakt val för den aktuella klienten och granten.
Registreringens förval och tidigare samtycken ger ingen av dem. Även
`team.view` prövas vid varje anrop.

| Operation | Anropsväg | OAuth och verksamhetsbehörighet |
| --- | --- | --- |
| `list_activities`, `get_activity`, `get_activity_series` | `call_tool` | `activities.read`, lagåtkomst |
| `list_activity_types` | `call_tool` | `activities.manage`, `activity.manage` |
| `create_activity`, `update_activity`, `delete_activity` | `stage_tool` → användarens godkännande i Förena | `activities.manage`, `activity.manage` |
| `get_activity_attendance` | `call_tool` | `attendance.read`, `attendance.manage` |
| `save_activity_attendance` | `call_tool`, endast på uttrycklig begäran | `attendance.write`, `attendance.manage` |

Aktivitetslistan visar 50 tillfällen per sida. Standardintervallet täcker 30
lokala kalenderdagar inklusive pågående aktiviteter. Ett uttryckligt intervall
kan även hitta ett avslutat tillfälle inför närvarorättning. Serier beräknas
med den befintliga veckoregeln, högst 100 tillfällen. `following` använder
Förenas serieåtgärd från det valda tillfället framåt. Granskningen visar
berörda datum, överhoppade undantag och borttagning eller inställning per datum.
Skyddade importer ändras i källsystemet. En ändring som skulle påverka bemanning
eller radera närvaro eller kallelser hänvisas till Förena.

Förhandsvisning och öppning av granskningslänken lämnar databasen oförändrad.
Det krypterade förslaget gäller i 30 minuter och binder innehåll, aktör,
klient, grant och mål. Webbens serveråtgärd läser om underlaget när personen
trycker **Godkänn och genomför**. Databasen verifierar grant, lagbehörighet och
revision och sparar domänändringen med kvittot i en transaktion. Upprepning av
samma godkännande returnerar kvittot. Samma länk visar sparstatus under sin
giltighetstid. Skapande använder webbkalenderns transaktion utan kallelser
och bevarar databasens ordinarie domänhändelser.

Närvarolistan omfattar medlemskap som gäller på aktivitetsdatumet och de
faktiskt kallade gäster vars kallelser ledaren får se. `partial` anger om rapporten bygger på enskilda markeringar. `needsReview` anger om en fullständig genomgång återstår. En tidigare helrapport kan behöva granskas igen. Utelämnade personer behåller sin status.
`present`, `absent` och `unknown` avser faktisk närvaro. Kallelsesvar läses
via RSVP-verktyget med separat samtycke. MCP sparar 1–25 uttryckligt angivna
markeringar för en startad, ej inställd aktivitet med kontroll av föregående
status och återförsök med samma `requestId` från listan i upp till 24 timmar. Därefter behöver ledaren läsa listan och fatta ett nytt beslut. Webbens genomgång av hela listan
kontrollerar både rapportens tidpunkt och aktuell deltagarlista före atomärt helrapportssparande. Kalender och historik visar att en delrapport återstår att granska. Extern inlämning till RF
eller kommun ingår inte.

Den autentiserade katalogoperationen `get_workflow_skill` läser källtexten för antingen `forena-aktiviteter` eller `forena-narvaro`. Samma filer exponeras som MCP-resurser och i den officiella Skills-utökningen. Se [anrop och verifiering i ChatGPT](mcp-chatgpt.md#aktiviteter-närvaro-och-skills).

#### Gräns för ett framtida godkännande av klubbstart

Den här katalogen exponerar varken commit eller approve. Ett separat framtida
godkännandesteg behöver visa den normaliserade förhandsvisningen för en
behörig person och kräva ett uttryckligt beslut. Servern behöver binda ett
ogenomskinligt engångs-id till aktör, OAuth-klient och grant, operation,
målresurs, normaliserat innehåll (inklusive vald första administratör),
innehållsversion och sista giltighetstid. Ett ja i samtalet räcker inte.
Vid godkännande måste servern verifiera samma aktör, aktivt samtycke,
aktuell ändringsbehörighet, oförändrat underlag och giltighetstid.
Ändrade uppgifter kräver ny förhandsvisning och nytt beslut. Spara beslut,
domänändring och idempotenskvitto atomärt under samma nyckel. Upprepade
eller samtidiga godkännanden för samma beslut och innehåll ska returnera
samma sparade resultat, med endast en domänändring. En återanvänd
nyckel med annat innehåll ska avvisas. Kraven för första och sista
klubbadministratör beskrivs även under klubbstart nedan.

<details>
<summary>Arkiv för äldre Next-versioner med Supabase som OAuth-utfärdare</summary>

Följande konfiguration och exempel avser den tidigare implementationen.

## Historisk verktygskatalog för äldre Next-versioner

| Verktyg | Resultat | Behörighet |
| --- | --- | --- |
| `list_teams` | Lag-id, namn och förenings-id, 25 kandidater per sida | `team.view` eller aktiv egen/barns deltagarmedlemskap |
| `get_team_overview` | Tidszon och högst fem kommande aktiviteter | Samma åtkomst som lagassistenten |
| `get_team_member_names` | Aktiva spelares och ledares visningsnamn | `team.view` |
| `get_accepted_participant_names` | Visningsnamn på dem som tackat ja | `invitation.manage`, aktivitet i lagets tillgängliga översikt |
| `prepare_activity_draft` | Validerat engångs- eller serieutkast | `activity.manage` |

`list_teams` paginerar RLS-synliga kandidater och filtrerar sedan med
applikationsbehörighet. Fortsätt med `nextOffset` tills värdet är `null`, även
om en sida saknar tillgängliga lag. Namnlistor begränsas till 500 rader och
anger `truncated` när gränsen nås.

Familjeöversikten innehåller bara egna/barnens svar. Behöriga
kallelsehanterare får antal ja, nej och obesvarade. Varken svarskommentarer,
kontaktuppgifter, personnummer, dokument eller assistentminnen returneras.
Servern återanvänder lagassistentens behörighetsfiltrerade kontext internt men
bygger ett mindre MCP-svar. Namnverktygen gör uttryckliga behörighetskontroller
före sina avgränsade läsningar. Databasfel ger verktygsfel utan SQL-detaljer.

Aktivitetsförslag använder samma validering som webbappens editor. Datum och tid
avser föreningens tidszon; serie använder ISO-veckodagar 1–7.
`prepare_activity_draft` returnerar `saved: false` och `reviewRequired: true`.
Resultatet är ett förslag att granska och föra över till appens aktivitetsformulär;
det finns ännu ingen automatisk importlänk. Inga aktiviteter, kallelser eller
meddelanden skapas. Servern anropar ingen AI-modell; MCP-klienten står för AI:n.

## Autentisering och konfiguration

Använd en giltig **Supabase access token för en inloggad användare** som
`Authorization: Bearer <access-token>`. Klienten behöver kunna skicka egna
HTTP-headers. Token kan erhållas genom Supabase-inloggning i samma projekt;
en redan autentiserad Supabase-klient har den i
`(await supabase.auth.getSession()).data.session?.access_token`.
Klienten ansvarar för tokenförnyelse genom sin ordinarie Supabase-session.
Skicka endast access token till MCP-servern, aldrig refresh token.

Servern verifierar signatur/utgångstid med `getClaims`, kräver rollen
`authenticated` och kontrollerar användaren med `getUser`. Anropet körs genom
projektets publishable key med användarens token och vanliga RLS-policyer.
Cookies, anon/service-role tokens och klientangivna användaridentiteter accepteras
inte. Browser-sessionens proxy hoppar över exakt `/api/mcp`.

OAuth-samtycke och resource discovery finns nu, men är **avstängda som standard**.
Supabase-konfiguration, klientregistrering, token-audience och granskning av RLS
måste slutföras separat; denna ändring aktiverar inget i Supabase eller produktion.
Kopiera inte långlivade eller privilegierade nycklar för att kringgå detta.
Befintliga access tokens kan förbli giltiga till utgångstid
efter utloggning; omedelbar sessionsåterkallning kräver ytterligare sessionskontroll.

Miljövariabler:

- `NEXT_PUBLIC_SUPABASE_URL` och `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` som i appen.
- `SITE_URL`: kanonisk app-URL, sätt uttryckligen i produktion. Requests med
  `Origin` accepterar bara denna origin. Utan `SITE_URL` används request-URL för
  lokal utveckling. Klienter utan `Origin` fungerar över vanlig bearer-auth.

Ingen service role-nyckel, AI Gateway-konfiguration eller migration behövs för
bearer-token-läget eller dessa sidor. Produktions-OAuth kan kräva separat
token-hook och RLS-migration enligt nedan.
Token ska inte sparas i Git eller loggas. Verktygsanrop loggar verktygsnamn,
användar-id, utfall och latens, aldrig token, argument eller resultat.
Requests är begränsade till 64 KiB och svar får `Cache-Control: no-store`.
GET och DELETE returnerar 405; servern har ingen SSE-prenumeration eller
MCP-session att stänga. Rate limiting kan införas i driftens gateway.

## OAuth: samtycke och discovery

`/oauth/consent?authorization_id=…` använder Supabase Auths OAuth-server.
Sidan kräver inloggning och visar klientnamn, klient-id, returadress och begärda
`openid`, `email`, `profile`-rättigheter. Okända klienter/rättigheter nekas.
Godkänn/avbryt är server actions (POST med Next.js origin-kontroll), aldrig GET.
Varje beslut verifierar användare och hämtar auktoriseringen på nytt innan
Supabase får approve/deny. Bara Supabase-resultatet får bestämma returadress;
efter ett beslut måste origin och sökväg matcha den verifierade klientadressen.
Redan godkända auktoriseringar kan returnera en färdig Supabase-redirect.
Utgångna länkar och fel visar ett neutralt fel utan token eller API-detaljer.
Magic-link-inloggning behåller `next` så att samtycket kan återupptas.

Publik RFC 9728-metadata finns på båda adresserna:

- `/.well-known/oauth-protected-resource`
- `/.well-known/oauth-protected-resource/api/mcp`

De annonserar `FORENA_MCP_RESOURCE_URL` som resource och
`FORENA_MCP_OAUTH_ISSUER_URL` som authorization server när dessa är satta.
Annars används `SITE_URL/api/mcp` respektive
`NEXT_PUBLIC_SUPABASE_URL/auth/v1`. Issuer anges exakt som i OAuth-serverns
metadata, inklusive sökväg och eventuell avslutande slash; det är inte
Förenas `/oauth/consent`-adress. `resource_metadata` i Bearer-challenge pekar
på discovery-adressen på den konfigurerade MCP-adressens origin. Anonyma MCP-POST
får `WWW-Authenticate` med `resource_metadata`. Proxy uppdaterar inga cookies
för dessa discovery-adresser. Metadata kommer aldrig från inkommande Host.
Om OAuth är avstängt eller konfigurationen är ogiltig svarar discovery 503,
samtyckessidan visar inaktivt läge och MCP använder sin tidigare Bearer-challenge.

### Separata publika adresser

Exempel (ersätt adresserna med installationens faktiska värden):

```dotenv
SITE_URL=https://forena.example
FORENA_MCP_RESOURCE_URL=https://mcp.forena.example/api/mcp
FORENA_MCP_OAUTH_ISSUER_URL=https://auth.forena.example/auth/v1
```

OAuth-serverns discovery publicerar authorize/token-endpoints; de konfigureras
inte separat i Förena. Den publika OAuth-adressen ska höra till samma Supabase-
projekt som appen använder för samtycke och tokenvalidering. En extern issuer
från en annan identitetsleverantör stöds inte genom att bara ändra adressen.
MCP-hostens proxy behöver vidarebefordra både `/api/mcp` och de två
`/.well-known/oauth-protected-resource`-adresserna till Förena.
Konfigurationen skapar inga domäner, proxyregler eller OAuth-klienter.

Sätt variablerna per miljö i Vercel (Settings → Environment Variables), och
lokalt i `.env.local`. Driftsätt en ny version efter ändringen. Callback-adressen
registreras fortfarande på OAuth-klienten i Supabase; den är inte MCP-resourcen
eller issuer-adressen.

### Installationssteg (administratör)

1. Aktivera Supabase OAuth Server (beta) i Auth-inställningarna. Ställ Site URL
   till Förena-adressen och Authorization URL Path till `/oauth/consent`.
   Lokal `supabase/config.toml` har redan sökvägen men lämnar funktionen avstängd.
2. Registrera klienten manuellt i Supabase. Använd den exakta callback-URL som
   AI-klienten visar; inga jokertecken. Behåll dynamisk registrering avstängd.
   Konfigurera klient-id och eventuellt klienthemlighet i AI-klienten, aldrig
   i Förena-sidan eller ett `NEXT_PUBLIC_`-fält.
3. Sätt servervariablerna `SITE_URL` (en HTTPS-origin utan sökväg),
   `FORENA_MCP_OAUTH_CLIENT_IDS` (kommaseparerad tillåtelselista) och till sist
   `FORENA_MCP_OAUTH_ENABLED=true`. Lokal HTTP accepteras bara för localhost/
   127.0.0.1 i icke-produktionsläge. Supabase-URL måste också vara en origin.
   Sätt vid behov `FORENA_MCP_RESOURCE_URL` till den fullständiga publika
   MCP-adressen (sökvägen måste vara `/api/mcp`) och
   `FORENA_MCP_OAUTH_ISSUER_URL` till den fullständiga issuer-adressen.
   Båda är servervariabler, utan `NEXT_PUBLIC_`. Tomma värden använder förvalen.
   Ogiltiga värden stänger OAuth-discovery; ingen fallback till förval sker
   för en felaktig explicit adress.
4. **Konfigurera och verifiera resource-audience innan aktivering.** MCP kräver
   att signerade OAuth-token har ett tillåtet `client_id` och `aud` som innehåller
   exakt den konfigurerade MCP-resourcen (`FORENA_MCP_RESOURCE_URL`, annars
   `SITE_URL/api/mcp`). Supabases standardaudience `authenticated` räcker
   därför inte. En separat Custom Access Token Hook/issuer-konfiguration behöver
   ge rätt audience och bevara det som Auth/PostgREST behöver. Hooken ingår inte
   här. Om ert Supabase-flöde inte kan binda rätt audience till begärd resource,
   lämna funktionen avstängd. Vanliga användartoken utan `client_id` fungerar
   fortsatt i det manuella läget; OAuth-token utan korrekt audience nekas.
5. **Granska RLS för OAuth-klienter.** En OAuth-token kan användas direkt mot
   Supabase och får annars samma databasbehörigheter som användaren. Förena-MCP:s
   verktygsfilter begränsar inte direkt databasåtkomst. Inför vid behov restriktiva
   policyer baserade på signerad `client_id`, inklusive skydd mot skrivningar och
   kontaktdata. `openid/email/profile` är identitetsrättigheter, inte egna
   MCP-läs-/skrivscopes och inte en ersättning för RLS. Inga sådana policyer
   läggs till automatiskt i denna ändring.
6. För `openid` behöver Supabase asymmetriska signeringsnycklar (ES256/RS256).
   Testa klientens discovery, Authorization Code + PKCE, godkänn/avbryt,
   tokenförnyelse, fel audience, okänd klient och lagisolering i en testmiljö
   med syntetiska data innan anslutningen används med medlemsdata.

Supabase äger authorization-server-metadata, authorize/token-endpoints och JWKS.
Förena annonserar inte sig själv som issuer och skapar inte en konkurrerande
`oauth-authorization-server`-fil. Supabase discovery finns normalt på
`https://<project>.supabase.co/.well-known/oauth-authorization-server/auth/v1`.
Kontrollera installationens faktiska metadata och klientstöd före driftsättning.
Samtyckessidan ensam gör inte installationen färdig för ChatGPT.

Officiella referenser:

- [Supabase OAuth Server](https://supabase.com/docs/guides/auth/oauth-server/getting-started)
- [Supabase token security och RLS](https://supabase.com/docs/guides/auth/oauth-server/token-security)
- [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)

## Anslutningssida i appen

Den publika sidan `/connect` visar serveradressen och instruktioner, inklusive
den aktuella begränsningen för ChatGPT. Den nås från **Anslut AI** i den
gemensamma menyn och från profilens Integrationer-avsnitt. Kopieringsikonen
kopierar endast den publika MCP-adressen, aldrig någon token. Vid nekad
urklippsåtkomst markeras adressen för manuell kopiering. `SITE_URL` används
när den är satt; annars visas adressen för den aktuella sajten.
`FORENA_MCP_RESOURCE_URL` har företräde, även när OAuth är avstängt.

## Anslutningsexempel

En klient med TypeScript-SDK:n kan ansluta så här:

```ts
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const client = new Client({ name: "forena-client", version: "1.0.0" });
const transport = new StreamableHTTPClientTransport(
  new URL(`${process.env.FORENA_URL}/api/mcp`),
  { requestInit: { headers: {
    Authorization: `Bearer ${process.env.FORENA_ACCESS_TOKEN}`,
  } } },
);
await client.connect(transport);
const teams = await client.callTool({ name: "list_teams", arguments: {} });
console.log(teams);
await client.close();
```

Använd lokalt `FORENA_URL=http://localhost:3000`, en syntetisk testanvändare och
en access token från den lokala Supabase-instansen. Testa sedan
`get_team_overview` med ett lag-id från `list_teams`.

Automatiska tester verifierar riktig MCP-initialisering, tool discovery,
verktygsanrop, tokenhantering, origin/body-gränser, nekad åtkomst, lagisolering,
minimerade svar och serievalidering. Databaspolicyn täcks separat av befintliga
Supabase-isolationstester. Ett end-to-end-test med verklig Auth/PostgREST och en
extern MCP-klient behövs även i avsedd testmiljö före användning med medlemsdata.

</details>

### Klubbstart för systemadministratörer i Next

På `/api/mcp` ger `clubs.setup.status` tillgång till `get_club_setup_status` för
en publik klubbslug. Första sektionen är den tidigast skapade kvarvarande sektionen.
Status visar om en ägare eller administratör finns och om en skickad inbjudan
fortfarande väntar och är giltig i tid. `clubs.setup.preview` ger tillgång till
`preview_create_club`, som kontrollerar klubbadress och disciplin och visar
namn, adress, sektion, disciplin och tidszon. Adressen reserveras inte.
Båda behörigheterna väljs uttryckligen. Upptäckt och varje verktygsanrop
kräver aktuell systemadminroll i användarens Supabase-session.

En separat PR för `create_club` behöver en gemensam domäntransaktion som
kopplar en uttryckligen vald, verifierad första klubbadmin till klubben vid
skapandet. Systemadminrollen ensam får inte ge medlemskap. Bekräftelsen måste
binda aktör, vald admin och normaliserat förhandsvisat innehåll. Upprepade och
samtidiga försök måste återge samma resultat för samma idempotensnyckel och
avvisa ändrat innehåll. Inför och testa ett serialiserat sista-admin-skydd för
nedgradering och borttagning innan skrivverktyget registreras. Befintlig
hanterad klubbstart och det separata inbjudningsflödet ger inte dessa garantier.
