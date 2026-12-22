# Arkitektur

Förena byggs som en multi-tenant-applikation där varje skrivning går genom ett
validerat applikationskommando. Gränssnitt och AI-assistent använder samma
kommandon; AI:n får aldrig direkt databasåtkomst.

Webbappen och API:erna körs i Next.js. Supabase hanterar inloggning och
PostgreSQL. Kallelsesvar och närvaro använder samma sessions- och
behörighetskontroller som övriga anrop från webbappen.

## Lager

1. **Domän** – förening, lag, person, aktivitet, kallelse och medlemskap.
2. **Applikation** – kommandon, behörighetskontroll och transaktioner.
3. **Infrastruktur** – PostgreSQL, objektlagring, push, mejl och AI-provider.
4. **Gränssnitt** – server-renderad webbapp och installerbar PWA.

## Spelarutvärdering och gemensamma läsvyer

I [capability-paketet](../src/capabilities/player-evaluation) ligger React-editorn,
Zod-kontraktet och serverns beräkningar tillsammans. Editorn skickar ändringar
via Next-rutter för `player-evaluation` och `player-evaluation/scores`. Servern
använder användarens Supabase-session och RPC:n `player_evaluation`. SQL äger
åtkomstkontroll, aktuellt underlag och transaktioner.

[Rutten för läsvyer](../src/app/api/teams/%5BteamId%5D/read-views/route.ts)
registrerar bidrag till aktivitetsdialogen och lagrapporten. Servern beräknar
grupper, markeringar och tabeller. [Den gemensamma värden](../src/extensions)
validerar version 1 och visar listor, grupperade listor, tabeller och information.
Aktivitetsdialogen behöver bara lagets och aktivitetens ID. Nya bidrag med
samma vytyper behöver ingen egen React-renderare.

## Gränssnitt och skärmstorlekar

Alla vyer utformas mobile-first. Utgå från en smal telefon i stående läge,
inklusive installerad PWA på iPhone, och bygg ut layouten för större skärmar.
Det gäller även administration, formulär, kalender, dialoger och nya funktioner.

- Sidans bredd ska följa viewporten utan horisontell scroll vid 320, 375 och
  390 CSS-pixlar. Testa även 768 pixlar och desktop.
- Rutnät och flexinnehåll måste kunna krympa (`min-width: 0`, `minmax(0, 1fr)`);
  långa namn, e-postadresser och annan dynamisk text ska brytas eller avkortas
  där det är begripligt. Dölj inte sidans overflow för att maskera ett fel.
- Flera kolumner, knapprader och täta tabellrader ska staplas eller radbrytas på
  telefon. Kalendern ska fortfarande gå att använda utan att sidan blir bredare.
- Dialoger ska rymmas i både bredd och höjd och ha nåbara åtgärdsknappar.
  Kontrollera även tangentbord, större text och tryggt tryckbara mål.
- Granska varje ny eller ändrad vy i telefonbredd och desktop, med realistiskt
  långa värden. Kontrollera `document.documentElement.scrollWidth <= innerWidth`
  och åtgärda det element som orsakar overflow.

### Designtokens

[DESIGN.md](../DESIGN.md) och referenserna under `public/design` styr den visuella
riktningen. `globals.css` äger gemensamma färg-, typografi- och ytvariabler.
Primär åtgärdsfärg är separat från textfärg. Rotlayouten laddar lokalt paketerade
Newsreader och Plus Jakarta Sans. Se [designreglerna](design-spec.md) för hur
skillnader mellan referensens YAML, text och HTML har lösts.

### Direkta kallelsesvar i översikten

`PersonalOverview` grupperar familjens serverfiltrerade aktiviteter och renderar
`OverviewInvitationResponse` per person. Samma kort används i lag- och
familjeöversikten. Endast aktivitetsrubriken öppnar detaljer. Varje svar går till
det befintliga autentiserade `respond`-API:t med exakt kallelse-ID; utelämnad
kommentar bevarar den tidigare kommentaren. API:t kontrollerar att en rad faktiskt
uppdaterades innan det returnerar framgång. Familjeavgränsningen behålls. Befintlig RLS styr åtkomsten och en privat
trigger nekar svar/kommentarer för inställda eller avslutade aktiviteter;
triggerns aktivitetslås skyddar även samtidiga livscykeländringar.
När servern har sparat ett svar uppdateras samma kallelse direkt i agendan
och alla inlästa kalendermånader i fliken. Det förlänger inte tiden till
nästa uppdatering av övriga aktiviteter. Väntande skrivning och fel är
avgränsade till personens rad.

### Gemensamma komponenter

`AppHeaderFrame` äger också inloggade fullständiga mobilvyers bottennavigation
(Min översikt, Mina lag, Meny). Samma menyinnehåll öppnas som en nedre panel,
och Mina lag öppnar `MyTeamsPanel` ovanför bottenmenyn. Panelen återanvänder
översiktens lag och föreningar. Om listan saknas eller är inaktuell hämtar
panelen den via `/api/me/teams`. Där använder `getPersonalTeams` samma
sessions-, medlemskaps- och rollkontroller med RLS som översikten.
Svaret innehåller inga personlistor, aktiviteter, kallelser eller bemanningsuppdrag.

Menyer, header och footer ska implementeras som centrala, återanvändbara
komponenter under `src/components`. Ett gemensamt sidskal komponerar dem i
layoutlagret. Enskilda sidor ska ange sitt innehåll och sin kontext, inte
implementera egna kopior av navigation, sidhuvud eller sidfot.

- En central menykomponent ska rendera navigationen från gemensamma
  menydefinitioner. Länkar, etiketter, ordning, aktivt val och synlighetsregler
  ska inte dupliceras mellan sidor eller mellan mobil- och desktopmenyer.
- Header och footer ska ha var sin gemensam komponent. Skillnader mellan
  publik vy, konto, förening, sektion, lag och systemadministration uttrycks
  genom kontext och definierade varianter, inte parallella implementationer.
- Behörighetsstyrda menyval ska utgå från serververifierad åtkomst. Gemensamma
  komponenter innebär inte gemensamma rättigheter: systemadministration
  förblir separat skyddad. Dolda menyval ersätter aldrig serverns kontroller.
- Layouten ansvarar för att header, meny och footer inte renderas dubbelt i
  nästlade vyer. Responsivt beteende och tillgänglighet hanteras i de gemensamma
  komponenterna så att rättningar får genomslag i alla berörda vyer.

Se [gränssnittets designregler](design-spec.md) för utformning och kontroll av
menyer, header och footer.

## Domänregler i första milstolpen

- Föreningsdata tillhör explicit en förening; profiler och push-prenumerationer
  tillhör i stället användaren.
- Ett lag tillhör exakt en förening.
- En kallelse avser en aktivitet och en medlem.
- Ett första svar får inte skrivas över utan ett separat ändringskommando.
- Bred kommunikation förhandsgranskas innan den skickas.

## Persistens

### Mitt konto: godkänd målbild

[Mitt konto-specen](specs/mitt-konto.md) är godkänd 2026-10-30; detta
beskriver beslutade krav, inte levererad funktionalitet. Kontot är gemensamt
över klubbar, medan personposter och rättigheter förblir klubbavgränsade.
Egna namn-/telefonändringar och behöriga barnändringar ska uppdateras
atomärt över berörda klubbar, med explicit bekräftade barnkopplingar,
revisionskontroll och klubbavgränsad historik. Sammankoppling är inte
personsammanslagning eller ny åtkomst. Personnummerinsamling ingår inte.

Vårdnadshavaråtkomst upphör vid 18 år. Den myndiga kan därefter godkänna
separat begränsad följaråtkomst per klubb. Efter förlust av sista
klubbkopplingen behålls kontot i 30 × 24 timmar med enbart kontohantering
och möjlighet till ny godkänd koppling. Därefter tas kontot och dess
privata data enligt specen bort; klubbarnas personposter och
verksamhetshistorik bevaras enligt separata regler. Systemadministratörer
är undantagna från kravet på klubbkoppling.

### Personlig arbetsyta över föreningar

Rotrutten `/` använder `getPersonalDashboard` och det centrala `AppShell` utan
organisationskontext. Den autentiserade användarens egna personposter och
`person_guardians` härleder familjen över samtliga föreningar. Läsningen filtrerar
kallelser uttryckligen på familjens person-ID:n även om användaren är ledare och
RLS tillåter mer. Aktiviteter hämtas via familjens lagmedlemskap, egen lagåtkomst,
personliga kallelser och auth-bundna `my_activity_duty_links`, över alla lag
och föreningar. Medlemskap och lagåtkomst kontrolleras vid aktivitetens lokala
datum. Sidindelning med exakt radantal
och batchade ID-uppslag hindrar tyst trunkering vid PostgREST:s radgräns.
Fel ger inte en falskt tom kalender. Inga service credentials, nya grants eller
ändrade RLS-policyer används.

Lagen under Mina lag härleds från aktiva familjemedlemskap och egna
åtkomsttilldelningar på klubbens lokala datum. En kallelse till ett annat lag
gör aktiviteten synlig men ger varken lagmedlemskap eller nya behörigheter.
Föreningsgenvägar bygger på egna föreningsmedlemskap och familjens kopplingar.
Aktivitetsdialogen återanvänds i familjeläge med aktivitetens verkliga klubb,
lag och tidszon. Administration sker inne på lagets sida.

`PersonalQueryProvider` håller en TanStack Query-cache i minnet per konto.
Den serverrenderade översikten ger agendan och underlaget för lag,
föreningar och familjefilter. Det gemensamma underlaget räknas som aktuellt
i 15 minuter, som längst till nästa lokala datumbyte i en berörd förening.
Agendan (`/api/me/agenda`) och varje kalendermånad (`/api/me/calendar`)
räknas som aktuella i två minuter. Inaktuella uppgifter hämtas vid användning,
när fliken återfår fokus eller vid återanslutning. Ingen regelbunden hämtning sker.

Sparade ändringar av aktiviteter, bemanning eller närvaro och inkommande
aktivitetsnotiser markerar agendan och kalendern som inaktuella.
Ändrade medlemskap och roller påverkar även lag- och föreningslistan.

PostgreSQL körs genom Supabase. Lokalt startar Supabase CLI en containerbaserad
stack med databas, Auth, Storage och Studio. Schemat hanteras med SQL-migrationer
i `supabase/migrations` och kan återskapas deterministiskt med `npm run db:reset`.

Databasen innehåller `organizations`, `profiles`,
`organization_members`, `teams`, `people`, `person_guardians`, `memberships`,
`activities`, `invitations`, `push_subscriptions`, `notification_outbox` och
`audit_log`. Samtliga tabeller har Row Level Security. Hjälpfunktionerna
`is_organization_member` och `has_organization_role` används av policyerna för
att isolera föreningar och skilja vanliga medlemmar från ledare och administratörer.

Sektioner finns i datamodellen även när föreningen bara har en. Gränssnittet
döljer automatiskt sektionsnivån när det finns exakt en sektion, medan lagen
behåller kopplingen för behörighet, sidor och framtida rapportering. Roller kan
tilldelas på förenings-, sektions- och lagnivå genom `organization_members`,
`section_staff` och `team_staff`.

Den inloggade applikationen använder kanoniska arbetsyterutter som
`/o/ursvik-ik/t/f2016`. Framtida egna publika domäner kan peka ut samma förening
utan att ändra interna identiteter eller appens routing.

Serverkod och webbläsarkod har separata Supabase-klienter. Service role-nyckeln
ska aldrig exponeras som en `NEXT_PUBLIC_`-variabel eller skickas till PWA:n.

## Assistenten

Inloggade klubb-, sektions- och lagsidor visar en gemensam flytande assistent
via `AppShell` och `FloatingAssistant`. Dialogen bevarar samtalet vid minimering
och markerar nya svar. Byte av arbetsyta startar ett separat samtal; aktuell
sidrutt och en kort sidetikett skickas som kontexthint, aldrig sidans DOM,
personuppgifter eller en behörighetsgrund. Sidor kan ange en tydligare etikett,
exempelvis kalender. Detta är grunden för framtida sidanknutna verktyg.

`/api/ai/workspace-assistant` verifierar medlemskap och arbetsytans organisation
och sektion. Klubb- och sektionsassistenten kan läsa en begränsad lista av
publicerade kommande aktiviteter utan uppställning eller kallelsesvar. Ett
uttryckligt lagval delegeras till lagassistenten med förnyad lagbehörighetskontroll.
Medlems- och uppdragsfrågor använder `readWorkspaceMembers` över klubbens eller
sektionens lag, med förnyad `roster.manage`-kontroll för varje lag. Uppdragstyper
hämtas från `listWorkspaceResponsibilityTypes`. Summering räknar unika personer
per medlemsroll; uppdrag som kassör är separata från behörighetsprofiler.
Endast aktiva tilldelningar på klubbens lokala datum ingår. Om åtkomsten är
begränsad anges antalet lästa lag och svaret är uttryckligen ingen klubbtotal.
Omfattningen är laganknutna personer, inte klubbmedlemskap utan lag eller
målsmans-/kontoroller. Andra privata frågor över flera lag kräver att användaren
väljer ett lag. Medlemssvar formuleras från verifierade resultat på servern;
modelltext kan inte ersätta antal, namn eller omfattning. Aktivitetsutkast öppnar den gemensamma
redigeraren med serverhämtad lagkontext och sparas först efter granskning.
Redigerarens truppdata skickas inte till modellen.

Lagassistentens HTTP-adapter i `src/app/api/ai/team-assistant/route.ts` hanterar
request-validering och HTTP-svar. `withAuthenticatedRoute` verifierar sessionen
och ger anropet en användaridentitet och en Supabase-klient. `proxy.ts` uppdaterar
sessionens cookies; API-säkerheten förutsätter inte att anropet passerar proxyn.

AI-flödet finns i `src/lib/ai/team-assistant.ts`. Kontext och lagbehörighet,
skrivskyddade verktyg, utkast-schema och promptar ligger i separata moduler i
samma katalog. Promptarna väljer professionell, saklig ton för användare med
ledaråtkomst till laget, och varm, enkel ton för spelare och målsmän. Tonvalet
kommer från serverns lagbehörigheter och kan inte väljas i requesten.

Påminnelseverktygen läser aktuellt läge via `assessActivityReminder` och
returnerar ett skrivskyddat utkast med referenser till sparade delade minnen.
`confirmAssistantReminder` är ett separat autentiserat serveranrop efter ett
knapptryck; det kontrollerar behörighet och förhandsgranskningens fingeravtryck
innan `queueActivityReminder` köar utskicket. Samma skrivkommando används av
aktivitetsvyn. Ingen modell har ett verktyg för själva köningen. Se
[assistentminne](assistant-memory.md) för omfattning och skydd.

Kodägda disciplinpaket kan komponera deklarativa `capabilities`. Förmågan
`targetTeamSize` används av fotboll för matchtruppsnotiser till lagets
kallelsehanterare vid spelarbrist. Samma beroendefria TypeScript-definition används
av paketet och Supabase-arbetaren; databasadaptern verifierar disciplin, aktivitet,
aktuella spelarroller och mottagarbehörigheter. Aktivering och kontrolltider ärvs genom disciplinförval och kopieras vid
aktivitetens skapande. Regelkopior och beständig deduplicering lagras privat. Notiserna föreslår åtgärder men skickar inga extra
spelarpåminnelser utan ledarens bekräftelse. Se [discipliner](disciplines.md).

Återkommande aktivitetsutkast innehåller veckodagar och slutdatum och öppnar
aktivitetsdialogen i serieläge. Saknas slutdatum måste ledaren ange det innan
förhandsgranskningen. Utkastet valideras mot samma serieregler som dialogen och
sparas först efter ledarens granskning.
Arbetsflödet väljs av ett separat strukturerat modellanrop i
`team-assistant-intent.ts`, med aktuell fråga och samtalshistorik. Modellen väljer
aktivitetsutkast, kallelser, närvarohistorik, påminnelse, vanlig dialog eller
följdfråga och kan göra ett kort följdsvar självständigt med samtalets uppgifter.
Servern validerar resultatet och tillämpar behörigheter innan nästa steg.
Klassificeringen får inga medlemsdata, minnen eller skrivverktyg. Vid fel görs
ingen regexbaserad reservklassificering och inget efterföljande verktygsanrop.
Veckoupprepning och behov av extern evenemangsresearch väljs i samma anrop.
Kalenderberäkning och validering av datumformat förblir deterministiska.
Det extra anropets tid och tokenförbrukning loggas separat utan samtalstext.
Jev kan senare utvärderas som alternativ klassificerare mot svenska testfall;
den här versionen använder samma modell som resten av assistenten.

Assistenten översätter naturligt språk till typade verktygsanrop. Varje anrop
kontrolleras mot användarens roll och aktiv förening. Namn, avatar och tonalitet
kan anpassas per förening, men säkerhetsregler och systemprompt kan inte ersättas.

## MCP

Beslutad komplettering 2026-11-16, ännu inte implementerad:
[MCP-specens K-017–K-024](specs/mcp-koppling.md#krav) anger en deklarativ
`McpAccess` på verktygsmetoden, gemensamt tolkad för listning och anrop utan
dubblerade verktygsspecifika behörighetsregler. Discipliner och capabilities
ska kunna bidra med verktyg till registret; ägande paket härleds från
registreringen och kontrolleras tillsammans med aktuell lagaktivering och
resursbehörighet. Delning med webbassistenten innebär inte automatisk
MCP-exponering.

`src/app/api/mcp/route.ts` tar emot MCP-anrop i Next. `src/lib/chatgpt/entry.mjs`
kontrollerar värd och origin. `src/lib/chatgpt/resource.mjs` verifierar
OAuth-token och samtycke, skapar en Supabase-klient för användaren och
registrerar verktygen. Varje operation kräver aktuell verksamhetsbehörighet.
Aktivitetsändringar granskas i Förena. Intern närvaro kan sparas direkt
på uttrycklig begäran med separat samtycke. MCP-klienten står för AI:n.
Se [MCP-server och anslutning](mcp.md) för verktyg, autentisering och nästa steg.

Lagdashboarden och truppen använder `AppShell`. Den komponerar `AppHeader`
och vänstermenyn från samma `AppMenuContent`, med `TeamMenu` som central
lagnavigation. Vid 768 CSS-pixlar växlar hela navigationen mellan vänsterspalt
och mobilens dialogmeny; den visas aldrig på båda sidor samtidigt.
`/components` är en publik komponentreferens med enbart syntetiska data och
aktivitetsredigeraren i demoläge. Aktivitetshändelser lagras fortsatt, men
renderas inte som teknisk historik i den vanliga aktivitetsdialogen.

## Aktivitetstyper och gemensamma förval

`activity_types` innehåller systemets gemensamma katalog (utan organisationsägare)
med valfri `discipline_id`; äldre lokala specialtyper förblir föreningsägda.
Typreferenser använder identitet, medan en databas-trigger kontrollerar lokalt
ägarskap och lagets effektiva disciplin. Dokumentkopplingar förblir tenantbundna.

Disciplinens TypeScript-profil äger grundförval. `section_discipline_defaults` och
`team_discipline_defaults` lagrar sparsamma överstyrningar med riktiga mål-FK:er,
disciplinidentitet, paketversion och revision. Arvet är disciplin → sektion → lag;
klubb- och systemförval finns inte. Sektionen är ensam källa till lagets disciplin.
`values.options` lagrar valbara interna tidsvärden per fält; listorna ärvs
oberoende av valda förval och ersätts helt vid lokal override.
`loadActivityConfiguration` är den gemensamma läsvägen för dialog och assistent;
`resolveDisciplineDefaults` är den rena domänfunktionen för fältvis arv.
Skrivkommandot kontrollerar mål och behörighet på både server- och databasnivå.
`reminder_send_ats` materialiseras atomärt till påminnelsescheman vid samma
aktivitetsskrivning. Se [aktiviteters tidsregler](activity-time-rules.md).


## Schemalagda uppgifter och utgående kö

`private.scheduled_tasks` lagrar när registrerade uppgifter ska köras.
`scheduled-task-worker` utvärderar kallelser, påminnelser och disciplinregler
oberoende av leveransarbetaren. Beslut och köläggning sker atomärt; texten
materialiseras vid INSERT i outbox. `notification-worker` läser det generiska
`message`-fältet och hanterar transport och återförsök utan domänläsningar eller
omprövning. `scheduled_at` i outbox gäller enbart transportens återförsök.
Se [schemalagda uppgifter](scheduled-tasks.md).

## Deltagande och arbetsuppgifter

`invitations.activity_role` beskriver rollen i just aktiviteten och ger aldrig
behörighet. `add_activity_participants` är det atomära kommandot för att lägga
till klubbpersoner och köa deras ordinarie mottagare; vid ledaranmälan sparas
`registered_by` och inget utskick görs. Befintliga svar skrivs inte över.
Namnsökningen är kopplad till en aktivitet och kräver `invitation.manage`.

`activity_duty_types` är en återanvändbar katalog per lag med stabila ID:n.
`activity_duty_series` lagrar ett gemensamt uppgiftsupplägg inom aktiviteten;
`activity_duties` är sparade instanser som kan regenereras med bibehållna ID:n
för kvarvarande passnummer. Platser och ändringsförslag finns i separata
tabeller. Seriemallar ändrar inte bokningar utan förhandsgranskning och
genomförda uppgifter är låsta. Alla passändringar invaliderar seriens revision. Bokning och tilldelning är fristående från kallelsesvar.
Se [bemanningsschema](activity-duty-schedule.md) för datamodell, migration,
självservice, atomära ändringar och aktuella avgränsningar.

Uppgiftsschemat gäller alla lagaktiviteter, inklusive importerade matcher.
Assistentens `activity-duties`-flöde läser ett verifierat aktivitetsurval och
föreslår en uppgift per aktivitet. Endast separat knappbekräftelse får anropa
det atomära batchkommandot; kvitton för återförsök ligger privat utan klientgrants.
Lokala uppgifter kan följa ändrade aktivitetstider utan att importen eller
kallelserna skrivs om. Batch-ID förbereder framtida gemensam redigering.

Bemanningsförslag använder lagavgränsad statistik via `activity_duty_fairness`
och en deterministisk rangordning. Ledaren bekräftar ändringsbara förslag genom
samma atomära kommando som manuella tilldelningar. Schemaskrivning och köläggning
av bemanningsnotiser sker i samma databastransaktion.

### Kallelser mellan lag

Frågor om antal kallade och anmälda använder `listInvitationTeams` och
`readActivityInvitations`, avskilt från närvarohistoriken. Källaget anger vilka
spelare som räknas; mottagarlaget anger var aktiviteten hålls. Namngivna lag och
träningskategori tolkas från aktuell fråga före modellens argument. Ingen period
betyder pågående och kommande publicerade aktiviteter, utan påhittad historikperiod.
En angiven månad eller relativ period använder serverns kalenderberäkning.
Kallad omfattar alla svar; anmäld/tackat ja filtrerar `accepted`. Spelarens
medlemskap i källaget kontrolleras på aktivitetens lokala datum, även om spelaren
också tillhör mottagarlaget. Unika spelare och kallelsetillfällen summeras separat.
Läsningar sidindelas så att PostgREST:s radgräns inte ger en falsk exakt total;
för stort eller misslyckat underlag ger ett fel. Svarets antal och lista kommer
från verifierad läsning och kan inte ersättas med modellens påståenden.

### Historik och relativa perioder

Namngivna månader tolkas på servern: september utan år avser senaste förekomsten,
innevarande månad begränsas till dagens datum och uttryckligt år respekteras.
Den säkert tolkade perioden från aktuell fråga gäller före modellens datumfält,
så ett saknat slutdatum i verktygsanropet inte blockerar läsningen. Tvetydiga
månadsintervall och enskilda datum lämnas till det explicita datumflödet.
Historikens aktivitetsknappar hämtar aktuella detaljer med användarens session,
RLS och ny behörighetskontroll för aktivitetens faktiska lag. Den befintliga
aktivitetsdialogen öppnas i läsläge, liksom aktivitetslänkar från notiser, med
aktivitetens egen förening, lag och tidszon. Chatten finns kvar bakom dialogen.

Lagkontexten innehåller både lagnamn och `teamId`; aktuellt lag är historikens
förval när inget annat efterfrågas. Explicita historikfrågor kräver ett riktigt
`listHistoryTeams`-anrop och, när en period anges, ett `readActivityHistory`-anrop
genom SDK:ns `prepareStep`/`toolChoice`. Modellen får inte ersätta anropen med
kodtext. Utan lyckad läsning visas ingen obekräftad historiksammanfattning.
Historikflödet erbjuder inga minnes- eller påminnelseförslag. Metadata loggas
med verktygsnamn och antal resultat, utan frågor eller historikdata.

Aktivitetsutkast innehåller valfritt `activityTypeId` från lagets tillgängliga
katalog. Träningsbegäranden väljer en typ med kategorin `session`, även för
serier. Modellen kan inte föreslå ett okänt katalog-ID. Dialogen behåller typen
vid konfigurationsladdning och tillämpar dess förval på orörda nya fält; ett
utkast vars typ blivit otillgänglig kräver ett nytt uttryckligt typval.
Begäranden som ”Jag vill ha träningar varje fredag” går direkt till utkastflödet.
En serie som påbörjats men fortfarande pågår begränsas till aktuellt lokalt
datum före förhandsgranskning; veckodagar och sluttid bevaras och ledaren ser
att passerade datum hoppas över. Enstaka eller helt passerade serier nekas.

Historikverktyget tolkar `relativeDays` från organisationens aktuella datum.
”De senaste tre veckorna” betyder 21 kalenderdagar inklusive idag; datumgränser
räknas i organisationens tidszon och visas i svaret. Vanliga svenska relativa
perioder förtolkas från den aktuella frågan, aldrig från äldre chattmeddelanden.
Databasen beräknar unika personer och deltagartillfällen före 200-postersgränsen.
Träning/match kräver registrerad närvaro, arbete kräver genomförandemarkering.
Fullständiga summeringar och aktivitetslistor kan visas även när personutdraget
är begränsat. Uppgifterna returneras separat från modellens fritext; åtkomst och
loggning följer samma kontroller som övrig aktivitetshistorik.

### Notislänkar och svar i aktivitetsmodal

Push för en aktivitet länkar till `/activities/{id}`. Inloggningen bevarar
returadressen. Sidan läser aktiviteten med användarens session och öppnar
samma detaljmodal som översikten. Befintliga appfönster navigeras och fokuseras
vid tryck; mottagen push uppdaterar data utan att öppna en modal.
Översikten visar svarsstatus. Svar och kommentar lämnas i modalen, vars API
bara returnerar den egna personens och de egna barnens kallelser, även för
ledare. Min översikt visar det bekräftade svaret direkt efter sparandet.
Ändrad kommentar kan sparas utan att välja svar igen. Inkommande push hämtar
även om svaren i en öppen modal, utan att kasta osparad kommentarstext.

### Redigering av befintlig serie

Ledaren väljer ett tillfälle eller detta och kommande tillfällen. RPC:n
förhandsgranskar och sparar samma urval atomärt med en kontrolltoken.
Passerade, inställda, importerade och individuellt ändrade tillfällen hoppas
över; den valda aktiviteten är utgångspunkt. Äldre skillnader i innehåll och
tider respekteras också. Datumförskjutning sker i klubbens lokala tidszon.
Aktivitetstyp ändras per tillfälle. Befintliga kallelsetider, svar och seriens
ursprungliga skapandemall bevaras. Tidsändring med uppgiftsschema kräver
separat anpassning och blockeras i seriekommandot. Nya enskilda ändringar
markeras med `series_exception` för kommande serieredigeringar.

Serieomfattningen gäller även borttagning. `delete_activity_series_from` använder
samma urvalsregler men validerar inte tider som inte ändras. Antal och datum
förhandsgranskas separat innan bekräftelse. Kontrolltoken och låsning skyddar
mot ändrat urval; hela borttagningen sker i en transaktion med auditlogg.
Varje tillfälle använder `delete_or_cancel_activity`: publicerade aktiviteter
med skickade kallelser ställs in, övriga tas bort. Historik och undantag lämnas kvar.

### Tomma arbetsytor och gemensamt sidskal

En behörig lagarbetsyta finns även utan kommande aktiviteter. Dataladdningen
returnerar då `activity: null` och tomma aktivitets-/kallelselistor, men behåller
behörigheter, trupp, uppgifter, familjeaktiviteter och saknad historisk närvaro.
Översikten visar ett tomt läge med assistenten och behörighetsstyrd skapandeåtgärd.
Ett databasfel får inte tolkas som ett tomt lag eller publik åtkomst.

Alla sidtyper använder `AppShell`, även publika vyer, konto, ansökningar och
administration. Skyddade systemsidor får skalet från systemlayouten; den delade
inställningsvyn skapar därför inget extra skal i systemläge. `AppFooter`
renderas en gång i rotlayouten. `OrganizationMenu` och `NavigationLinks` samlar
föreningslänkar och aktiv sidmarkering; serverkontroller avgör administrativa val.

### E-postverifiering av medlemsansökan

Den publika serveråtgärden sparar ansökan som `draft` och skickar en separat
verifieringslänk till målsman 1 via Resend. `start_membership_application` är
serverbegränsad och sparar ansökan och tokenhash i samma transaktion. En redan
inloggad föreningsmedlem slipper verifieringen endast om Auth-databasens
bekräftade e-postadress matchar målsman 1. Användar-ID hämtas från `getUser`,
inte formuläret. Inget konto, spelare eller medlemskap skapas vid verifiering.

Länken gäller 24 timmar och måste bekräftas med POST på en sida med det
centrala sidskalet. GET är skrivskyddad för att hantera mejlskanning. Verifiering
promoverar ansökan till `submitted` och sparar adress, tidpunkt och auditlogg.
Förbrukade länkar ger samma bekräftelse vid nytt tryck. Omskick kan begäras utan
att fylla i ansökan igen; det ersätter föregående länk och begränsas till ett
utskick per minut och tre per timme per mottagare över alla föreningar, inklusive nya ansökningar.
Misslyckad mejlleverans lämnar ansökan sparad och erbjuder omskick. Ett gemensamt
tak på 100 verifieringsutskick per timme omfattar alla föreningar, mottagare och
serverinstanser. Reservationen görs atomärt i databasen före mejlanropet.

Kansliet visar källa, inskickad tid, verifieringsunderlag och ansöknings-ID under
hopfällbara detaljer. Äldre ansökningar behåller sin status och märks som
`legacy`, utan fabricerade verifieringstidpunkter. De kan granskas som tidigare.

Historiksvar formuleras från verifierade summeringar, inte modellens slutsatser om fysisk närvaro. Namn hämtas endast från `attendance=present`. Frågor om ledare/spelare filtreras med medlemsrollen på aktivitetens lokala datum, inom samma organisation och lag med anroparens RLS. Rollsummeringar kräver kompletta detaljposter och komplett medlemsuppslag; vid trunkering ombeds användaren begränsa perioden. Saknad närvaroregistrering är inte bevisad frånvaro.

## Kodägda disciplinpaket

Bekräftat kravunderlag är uppdelat i [generell disciplinspec](specs/discipliner.md)
och [fotbollsspec](specs/fotboll.md). Den generella specens tekniska målbild har ett litet
utökningskontrakt och separata disciplin-/capabilityimplementationer ovanpå
befintliga verksamhetsmoduler. Aktivitetskärnan äger maxantal deltagare och
transaktionen för ja-svar/kapacitetskontroll. En orkestrerande tjänst i
utökningslagret äger atomär närvaro-/utfallsrättning genom publika kommandon.
Synkrona kontroller skiljs från beständiga händelser och informationsförfrågningar.
Målbilden för serverbeskrivna läsvyer finns i
[specen för spelarutvärdering och lagindelning](specs/spelarutvardering-och-lagindelning.md#beslutad-målbild-för-serverbeskrivna-läsvyer).
Befintliga regler mot cykler och korsvis intern repositoryåtkomst gäller fortsatt.

Fotboll har ett versionshanterat paket med separata schemastrukturer för sektion,
lag, lagmedlemskap, aktivitet och deltagande. Paketet kopplas via sektionens
katalognyckel och exponeras i aktivitetskonfigurationen. Systemadministrationen
visar kodägda definitioner skrivskyddade. Befintliga katalogdiscipliner och
äldre överstyrningar fungerar fortsatt; en konflikt mellan sektion och effektiv
lagdisciplin ger inget paket. Se [disciplinpaket](disciplines.md) för leveransens
omfattning och den verifierade UIK-kopplingen.

Disciplinernas värden lagras versionsrefererat i `private.discipline_values` med
disciplinreferens, objektankare, validerande och behörighetskontrollerad RPC samt optimistisk
revision. Matchförval kopieras av en insert-trigger; äldre tillfällen förändras
inte av nya lagförval. Se [disciplinpaket](disciplines.md) för API och native-vyer.


Disciplinernas editors och definitioner ligger i `src/disciplines/<key>`. Generella vyer och API:er väljer registrerat paket utan sportvillkor. Aktivitetens generella databashändelse anropar disciplinens runtime via schemaläggningsarbetaren; bounded operations sparar värden och flyttar/avbryter capability-kontroller atomärt. Se [discipliner](disciplines.md#disciplinkatalog-och-aktivitetshändelser).


## Beständiga capability-signaler

Capabilities kan lämna strukturerade signaler separat från notifieringsförslag.
Gemensam lagring hanterar aktiv/löst/avfärdad status, återkomst, revisionskontroll
och åtgärdshistorik. Utvärderingen körs genom schemaläggningsarbetaren, och
outbox ansvarar fortsatt endast för leverans. Se [signalernas modell och flöde](capability-signals.md).

Signalernas lyckade utvärderingar schemalägger endast nästa tidsgräns;
minutjobbet plockar förfallna jobb. Ändrade kallelsesvar publicerar det privata,
beständiga eventet `activity.invitation_response_changed` i skrivtransaktionen.
Signalprenumeranten kvitterar och kölägger atomärt; RPC:n är service-only och
händelsetabellen har RLS utan klientgrants. Se [signalflödet](capability-signals.md).

Formulärens datumfält använder `IsoDateInput` för validerad ISO-text. Aktivitetsplanering
återanvänder `ActivityDatePicker`, `ActivityRangeCalendar`, `ActivityTimeStepper`
och kompositionen `DateTimeRangeFields`. Kalenderkomponenterna
arbetar med lokala datumsträngar; tidszonskonvertering ligger kvar hos anroparen.
Tidsreglagen stegar 15 minuter och bevarar exakt minut vid direktinmatning.
Månadsvyn väljer start och slut i två klick; en ny sekvens återställer intervallet.
Datumfält bevarar namn, obligatoriskhet och gränser för formulärinlämning. `PersonSelectionList` är den gemensamma
kontrollerade listan för kallelsemottagare och närvaro. Varje vy äger sitt urval
och skickar fullständiga person-ID:n; filtrering ändrar bara synliga rader.
Roll- och undergruppssnabbval återanvänds i närvaro och Skicka nu. De påverkar
bara visade, tillåtna personer och behåller dolda val. Undergrupper hämtas
lagavgränsat med den autentiserade RLS-klienten efter befintlig behörighetskontroll.

Min översikts agenda visar alla publicerade kommande aktiviteter
i familjens lag, via medlemskap eller användarens egen lagåtkomst vid aktivitetens
lokala datum. Personliga gästkallelser och bokade uppgifter inkluderas också.
Läsning använder användarens session och RLS; klubbmedlemskap ensamt fyller inte
kalendern med andra lag. Osända kallelser ger inga svarsknappar eller svarstatus.

`invitationAvailable` delar kallelsetidens regel mellan personlig översikt,
aktivitetsdialogens personliga kallelse-API och svar-API. Framtida kallelser
returneras inte från dialogens API; svar och kommentarer nekas med 409 tills
kallelsetiden infaller. Null kallelsetid behåller direkt-/äldre kallelsers beteende.
Kontrollen avser appens schemalagda kallelsetid, inte leveranskvittens från mejl.

### Klubbstruktur och onboarding

Målbeslut i [klubbsidesspecen](specs/publik-klubbsida.md), K-036–K-037:
klubben kan anpassa logotyp, klubbnamn, profilfärger och omslagsbild i gemensamma
sidmallar och navigation. Samma identitet gäller för sektioner/grupper.
Egen CSS, fria sidlayouter och full återskapning av befintlig webbplats ingår inte.
Enligt K-038–K-040 har klubben alltid en Förena-adress och kan ansluta en
egen domän/subdomän med samma innehåll och identitet. Systemadmin ansluter
efter verifierat ägarskap. Klubbadmin förvaltar logotyp/färger/omslagsbild;
sektions-/lagadmin får inte ändra klubbprofilen. Vid användning av sökvägar på
befintlig webbplats krävs vidarebefordran där; DNS styr endast domännamnet.
Enligt K-041–K-042 används samma Förena-konto på klubbadresser och i neutral
app. Central inloggning får användas men ska bevara skyddad direktlänk och
återföra till samma klubb/sida. Samlad personlig översikt öppnas genom tydligt
val, inte automatiskt efter inloggning. Returadresser måste vara godkända;
gemensamt konto ändrar inte klubbarnas åtkomstgränser.

Målbeslut i [klubbsidesspecen](specs/publik-klubbsida.md), K-024–K-026:
ansökan till lag, fotbollsskola och läger ska dela medlemsansökans bas för
person-, kontakt-/vårdnadshavaruppgifter och verifiering. Klubben får lägga
till obligatoriska eller valfria frågor för skola/läger. Hälsouppgifter ingår
inte och får inte införas genom kompletterande frågor i första versionen.
Enligt K-027–K-028 bedömer ansvarig ledare platstillgång manuellt och
godkänner/avslår ansökningar. Automatisk platsgaranti och väntelista ingår inte.
Fotbollsskola/läger får visa pris och instruktioner för betalning utanför
Förena; ansökan eller godkännande är inte en betalningsbekräftelse.
Enligt K-031–K-034 anpassar gruppadmin formuläret, liksom klubb-/sektionsadmin
inom sina områden. Egna frågor stöder kort/längre text och enval/flerval.
Formulär kan öppnas/stängas manuellt eller med datum; inskickade ansökningar
behåller frågornas och svarens version från inskickningstillfället.
Enligt K-044–K-045 börjar nya formulär stängda och har antingen manuellt
öppet/stängt-läge eller datumstyrt läge från startdatum kl. 00.00 till hela
slutdatumets slut i svensk tid. Admin kan byta läge. Stängning hindrar nya
ansökningar men ändrar inte inskickade ansökningar eller deras granskning.

Målbeslut i [klubbsidesspecen](specs/publik-klubbsida.md), K-009: nyheter
ska kunna publiceras på klubb-, sektions- och lagnivå, med egna nyheter på
lagets sida. Enligt K-010–K-011 ska publiceringsrätt kunna tilldelas separat
till redaktörer utan administratörsroll. Administratörer får publicera inom
sitt område; tränaransvar ger ingen automatisk rätt. Enligt K-020 utser och
återkallar klubbadmin redaktörer inom klubben och sektions-/lagadmin inom sitt
område. Publiceringsrätt kan ingå i klubbens lagprofiler eller tilldelas direkt.
Systemadmin behöver först bli klubbadmin för att publicera klubbens innehåll.
Enligt K-012 väljer redaktören publik eller medlemssynlighet per nyhet. Medlemsnyheters
rubrik, ingress och innehåll visas endast för behöriga inom valt område.
Enligt K-013 visas klubbnyheter även på klubbens sektions-/lagsidor och
sektionsnyheter även på sektionens lagsidor. Lagnyheter visas på egna lagets
sida. Originalets avsändare och åtkomstgräns behålls; visningen ger inga nya
läsrättigheter och inga nyheter ärvs mellan klubbar.
Enligt K-014–K-016 har nyheter rubrik, ingress, formaterad text och valfri
huvudbild, med utkast/förhandsgranskning, direkt eller schemalagd publicering
i svensk tid samt redigering/avpublicering med ändringshistorik. Enligt
K-021–K-023 samarbetar områdets redaktörer/administratörer med åtkomst till
varandras utkast och historik; övriga saknar utkast-/förhandsgranskningsåtkomst.
Schemalagd publicering stoppas om schemaläggarens aktuella rätt saknas vid
publicering. Annan behörig kan granska och aktivera publiceringen igen.
Enligt K-046–K-047 gäller revisionsskydd med bevarat utkast och atomärt
sparande för nyheter och formulär. Avpublicering/synlighetsbyte gäller alla
berörda sidor och personlig översikt; nya hämtningar och direktlänkar ska
kontrollera aktuell publiceringsstatus och läsbehörighet.
Enligt K-017 samlar den neutrala personliga översikten relevanta nyheter från
personens och barnens klubbar, sektioner och grupper. Avsändaren framgår,
nyheter dedupliceras och medlemsnyheternas åtkomstkrav gäller fortsatt.
Denna samling ska inte visas i den klubbavgränsade upplevelsen.
Enligt K-043 ger nyhetspublicering inga automatiska mejl eller pushutskick i
första versionen. Nyheter visas i relevanta flöden; framtida utskick specificeras
separat. Medlemsansökningars befintliga bekräftelse-/beslutsflöden ändras inte.
Enligt K-018–K-019 får aktiva medlemmar och behöriga vårdnadshavare läsa
medlemsnyheter, liksom områdets administratörer/redaktörer utan eget medlemskap.
En lagkoppling ger lagets, sektionens och klubbens nyheter, inte syskonområdens
egna medlemsnyheter. Medlemsbaserad åtkomst upphör vid medlemskapets slut;
oberoende aktiva rättigheter behålls. Systemroll ensam ger ingen verksamhetsåtkomst.

Målbild i [klubbsidesspecen](specs/publik-klubbsida.md), K-007–K-008:
klubbens domän och gruppsökväg ska visa klubbens identitet och innehåll utan
andra klubbars aktiviteter eller navigeringslänkar. En separat neutral
Förena-app kan samla personens klubbar; byte dit sker genom ett uttryckligt val.
Teknisk domänanslutning och integration med befintlig webbplats återstår.

Målbeslut i den godkända [klubbsidesspecen](specs/publik-klubbsida.md),
K-004–K-006: lag, fotbollsskola och läger ska dela grundmodell för deltagare,
ledare, aktiviteter, behörigheter och ansökningar, med olika verksamhetstyper.
Alla anmälningar kräver ansvarig ledares godkännande. Godkännande kopplar till
den sökta gruppen och ger inte automatiskt medlemskap i ett annat lag.
Detta gäller verksamhetsgrupper, inte lagens undergrupper. Livscykeln följer
K-029–K-035 nedan; beslutet är inte implementerat genom specarbetet.
Enligt K-029–K-030 ligger även fotbollsskola/läger under en sektion och ärver
dess disciplin med samma områdesavgränsade administration som lag. De kan ha
arrangemangets start-/slutdatum; deltagare och historik behålls efter perioden.
Datumen inför ingen säsongsuppgift på ordinarie lag.
Enligt K-035 avslutar arrangemangets slutdatum inte automatiskt deltagarnas
gruppkopplingar eller åtkomst. Kopplingarna avslutas separat av behörig admin
enligt medlemsreglerna, så att efterinformation kan vara tillgänglig efter lägret.

Målbeslut i administrationsspecen, K-053–K-055: befintlig engångsaktivering
av första systemadmin behålls för en i förväg utpekad verifierad adress.
Inbjudningsacceptans kräver registrerat skickat utskick; vid leveransfel eller
oklar status behövs ny inbjudan. Samtidig acceptans/återkallning får inte lämna
en aktiv roll från den återkallade inbjudan.

Målbeslut i administrationsspecen, K-051–K-052: arkiverade behörighetsprofiler
är låsta för innehållsändring tills klubbadmin återaktiverar dem. Befintliga
tilldelningar gäller och kan återkallas. Profiler arkiveras i stället för att
raderas; arkivering och återaktivering loggas och historiken bevaras.

Målavgränsning i administrationsspecen, K-050: arkivering av lag och sektioner
kräver en separat spec och ingår inte i första målversionen. Objekt med historik
behålls; endast tomma objekt får raderas enligt borttagningsskydden.

Målbeslut i administrationsspecen, K-048–K-049: samtidiga ändringar skyddas
med revisionskontroll; konflikter stoppar sparandet och bevarar utkastet.
Administrativa skrivningar är atomära och kräver aktuell behörighet även från
redan öppnade sidor. En förbrukad accepterad inbjudan får enligt K-018 aldrig
återaktivera en roll som senare återkallats.

Målbeslut i administrationsspecen, K-047: systemadmin hanterar klubbuppgifter,
sektioner och lag i alla klubbar; klubbadmin hanterar motsvarande i sin klubb;
sektionsadmin får ändra sektionens namn och skapa/ändra/ta bort dess lag;
lagadmin får ändra egna lagets namn. Klubbskapande är enbart för systemadmin.
Borttagningsskydd gäller alltid och disciplinval/-byte följer disciplinspecen.

Målbeslut i administrationsspecen, K-045–K-046: roller, separata behörigheter
och profiltilldelningar gäller tills vidare som standard, med valfria start-/
slutdatum och automatisk aktivering/upphörande. Tidsgränser får inte lämna
systemet eller klubben utan administratör. Start gäller från kl. 00.00 och
slutdatum hela dagen i svensk tid. Systemet och klubbar med tillsatt första
admin måste ha minst en aktiv admin utan slutdatum. Den sista sådana rollen
får lämnas, återkallas eller tidsbegränsas först när en annan aktiv roll utan
slutdatum finns på samma nivå. Detta är inte implementerat genom specarbetet.

Målbeslut i administrationsspecen, K-043–K-044: administrationen ska visa
skrivskyddad historik med aktör, ändring och tidpunkt för struktur, tilldelningar,
återkallningar, inbjudningar/acceptanser och profiländringar/arkivering.
Systemadmin ser struktur och administratörsroller; klubbadmin ser klubbens
historik; sektions-/lagadmin ser relevanta ändringar inom sitt område.
Historik får inte kringgå kravet på separat klubbroll för verksamhetsåtkomst.

Målbeslut i administrationsspecen, K-035–K-036: fem separata lagbehörigheter
ska stödjas för aktiviteter, kallelser/bemanning, närvaro, lagmedlemmar och
ansökningsgranskning. Lagadmin får tilldela/återkalla inom sitt lag utan krav
på att mottagaren är målsman. Ansvar ger ingen automatisk behörighet.
Klubbar ska kunna anpassa behörighetsprofiler som samlar flera behörigheter
för tilldelning i en operation. Enligt K-037–K-038 får en person kombinera
direkta behörigheter och flera profiler. Effektiv åtkomst är summan inom
respektive lag; vyn visar varje källa. Återkallning av en källa bevarar
rättigheter från andra aktiva källor. Enligt K-039–K-042 förvaltar klubbadmin
profiler av de fem lagbehörigheterna; profiler får inte ge administratörsroller.
Lagadmin tilldelar/tar bort profiler inom sitt lag. Profiländringar gäller
befintliga tilldelningar efter visning och bekräftelse av berörda personer och
rättigheter. Arkivering stoppar nya tilldelningar men bevarar befintlig åtkomst
tills tilldelningarna återkallas.

Målbeslut i administrationsspecen, K-033–K-034: namnbyte på klubb/sektion/lag
ändrar inte adressnamn automatiskt. Klubbadress får ändras separat med
ledighetskontroll och varning om att gamla länkar slutar fungera. Sektioners
och lags egna adressnamn behålls. Lag ska inte ha någon säsongsuppgift i målappen;
äldre beskrivningar av säsongsredigering nedan gäller Next-nuläget. Rapporters
periodfilter är en separat fråga och får inte kräva en säsongsuppgift på laget.

Målbeslut i administrationsspecen, K-030–K-032: endast tomma sektioner/lag
utan kopplade medlemmar, aktiviteter eller annat sparat underlag får raderas.
Sista sektionen skyddas. Borttagning kräver bekräftelse och blockering förklaras;
backend kontrollerar aktuella beroenden vid skrivningen. Flytt av lag mellan
sektioner och radering av hela klubbar ingår inte i första målversionen.

Målbeslut 2026-10-28, K-026–K-028 i administrationsspecen: klubbskapandeguiden
ska inte ha något tidszonsfält. Enligt K-029 ska alla klubbar i målappen använda
`Europe/Stockholm`, inklusive automatisk sommar-/vintertid; aktivitetsklockslag
visas i svensk tid oavsett enhetens tidszon. Detta är ett specbeslut och ändrar
ännu inte befintliga tidsberäkningar. Första sektion med disciplin
krävs, första lag är valfritt och hela strukturen granskas och sparas atomärt.
Första klubbadmin tillsätts separat; initial avsaknad av klubbadmin tillåts och
ska framgå tydligt i systemvyn. Skyddet mot återkallning av sista klubbadmin kvarstår.

Enligt målbeslutet 2026-10-28 ska endast systemadministratörer få skapa
klubbar. Klubbadministratörer tilldelas eller bjuds in separat. I dag finns
även självregistrering enligt beskrivningen nedan. Se
[administrationsspecen, K-007](specs/administration.md#krav).

Målbeslut i samma intervju, K-008: systemadmin får hantera klubbuppgifter,
sektioner, lag och klubbadministratörer utan klubbroll. Systemrollen ger ingen
automatisk åtkomst till medlemsuppgifter, kallelser eller närvaro; det kräver
en separat, uttrycklig och loggad klubbroll. Klubbskapande ger ingen automatisk
klubbroll. Enligt K-019 får systemadmin tilldela sig själv klubbadminrollen i
en vald klubb via **Bli klubbadministratör**, med uttrycklig bekräftelse och
loggning. Ingen inbjudan från befintlig klubbadmin krävs.

K-020 anger en gemensam klubbadminroll utan separat klubbägare.
Alla klubbadministratörer ska ha samma mandat. Skaparen eller den först
utsedda får inga särskilda rättigheter. Dagens ägarroll beskrivs nedan.

Målbeslut K-009: klubbadministratörer får inom sin klubb bjuda in och återkalla
andra klubbadministratörer samt utse sektions- och lagadministratörer. Sista
klubbadministratören får inte återkallas. I dag tillåts systemadmin att
ta bort sista klubbadministratören.

Målbeslut K-010–K-011: sektionsadmin får utse och återkalla lagadmin inom sin
sektion; klubbadmin hanterar sektionsadmin. Lagadmin får tilldela avgränsade
behörigheter inom sitt lag, exempelvis närvaro och kallelser. Lagadmin får inte
hantera lagadministratörsroller; det gör sektions- eller klubbadmin.

Målbeslut K-021–K-023: klubbadmin får återkalla sektions- och lagadmin inom
klubben. Sektioner och lag får sakna egen admin eftersom överordnad admin kan
hantera området. Återkallning tar omedelbart bort rollens behörigheter men
bevarar medlemskap, historik och oberoende tilldelade roller; en öppen sida
eller fortsatt inloggning får inte bevara den återkallade behörigheten.

Målbeslut K-024–K-025: endast systemadmin får bjuda in och återkalla andra
systemadministratörer. Sista systemadmin skyddas även vid samtidiga ändringar.
Administratörer får lämna sin egen roll; sista system- eller klubbadmin måste
först ha en ersättare som accepterat rollen. En väntande inbjudan räcker inte.
Sektions- och lagadmin får lämna även om området därefter saknar egen admin.

Målbeslut K-012–K-015: administratörsinbjudningar på alla nivåer anger roll och
omfattning och kräver uttrycklig acceptans från rätt verifierade e-postadress.
Konto får skapas vid behov. Länkar gäller i sju dagar och kan återkallas; ny
inbjudan för samma adress, roll och område ersätter den gamla. Vid acceptans
måste inbjudaren fortfarande få tilldela rollen. Giltigheten är 168 timmar från
skapandet och förlängs inte av automatiska leveransförsök. Vyn skiljer väntande
leverans, skickad, leveransfel, accepterad, utgången och återkallad. **Skicka ny
inbjudan** ersätter den gamla länken och startar ny giltighet. Upprepad acceptans
ger inga dubbla roller och visar om rollen redan aktiverats. Samtidighet och
acceptans vid leveransfel regleras i K-054–K-055 ovan. Besluten är godkända
i specen men inte implementerade genom specarbetet.

`/system/organizations` ger plattformsadministratörer metadataadministration av
klubbar och sektioner. Klubbägare och klubbadministratörer använder samma
komponent via `/o/[slug]/admin/sections`. Dessa rättigheter ger inga extra
läsrättigheter till persondata, kallelser eller lagadministration.
Systemlänken visas i den gemensamma kontomenyn först efter en databasverifierad
plattformroll.

`/setup` och systemets klubbskapande delar ett trestegsformulär: klubb,
första sektionen med disciplin, granskning. Ett första lag är valfritt.
`create_club_workspace` sparar hela strukturen i en transaktion utan
exempelaktiviteter. Självregistrering ger skaparen ägarrollen. Systemets
hanterade klubbskapande ger inte systemadministratören klubbmedlemskap.
Klubbskapandet skapar strukturen utan mejl. Första klubbadministratören kan
sedan tilldelas eller bjudas in från klubbens sida i systemadministrationen.

Metadata-RPC:er har invoker-wrappers och avgränsade definer-kommandon i det
icke exponerade schemat `administration`. Varje kommando verifierar identitet,
plattformroll eller klubbroll, och binder sektioner till klubben. Ändringar
loggas i `audit_log`. Sektionens URL bevaras vid namnbyte; byte av disciplin
med lag eller sparat sektionsunderlag kräver en separat migrering.

Databastriggers stoppar borttagning av sista sektionen och sektioner med
lag, ansvariga, medlemsansökningar, förval eller minnen. Discipliner kan bara
tas bort utan kopplingar, sparade disciplinvärden, historik eller installerade
kodpaket. Skydden gäller även direkta tabellkommandon, inklusive relationer
som tidigare hade `ON DELETE SET NULL`.

Klubbens adressnamn kan ändras via samma metadata-RPC. Unikhetsvillkoret i databasen
förhindrar samtidiga dubletter. `club_slug_available` returnerar bara en boolean
för inloggade användare; undantag för egen klubb kräver administratörsbehörighet.
Byte av adressnamn ändrar URL:er och kräver att äldre länkar uppdateras.
Disciplinkategorier är en separat katalog med RLS, läsning för inloggade och
skrivning endast för systemadministratörer. Främmande nyckel hindrar borttagning
av använda kategorier; kategori är gruppering och styr ingen domänlogik.

`club_structure` returnerar `canChangeDiscipline` per sektion. Den privata
hjälpfunktionen `section_discipline_change_allowed` används av både läsningen
och sparkommandot, så att formulärets låsning följer databasens regel för lag,
sektionsförval och sektionsminnen. Äldre svar utan flagga behandlas som låsta.

Äldre sektioner med `discipline_id = null` kan behålla null vid namnbyte, även
om disciplinvalet är låst. Nya sektioner kräver fortfarande disciplin, och en
befintlig disciplin kan inte tömmas. Databasen kontrollerar det sparade värdet.

### Versionskontroll i öppna sidor

`npm run build` genererar ett unikt bygg-ID i `public/app-version.json` via
`prebuild`. Next-konfigurationen bäddar in samma ID i klientpaketet.
`AppUpdateNotice` i rotlayouten jämför det inbäddade ID:t med den statiska filen
vid öppning, var femte minut på synliga online-sidor samt när sidan blir synlig
eller anslutningen återkommer. Filen hämtas utan klient-/CDN-cache och innehåller
inga användaruppgifter; service workern cachar den inte. Klientens ursprungliga
ID ändras inte vid RSC-uppdatering eller navigation. Avvikande ID omfattar även
återställning till tidigare version. Nätverksfel ignoreras och inga omladdningar
sker automatiskt. Kontrollen stannar när notifieringen visas och städar timers,
lyssnare och pågående anrop vid avmontering. Utvecklingsservern kontrollerar inte
versioner. Bygg alltid via `npm run build`, även vid egen drift.

Stängning av notisen startar en separat entimmestimer med en absolut
tidsgräns i komponentens lokala tillstånd. Vid återgång till fliken kontrolleras
tidsgränsen också genom `visibilitychange`; en pausad bakgrundstimer förlänger
inte väntetiden. Varje ny stängning startar om timmen. Väntetiden gäller
endast aktuell flik under samma sidlivslängd, utan beständig lagring eller
fliksynkronisering. Timern och lyssnaren städas vid avmontering. Notisen
laddar bara om efter ett uttryckligt klick på ”Ladda om”.

Systemets klubblista använder `system_clubs`, en invoker-wrapper runt ett
auktoriserat kommando i `administration`. Det returnerar enbart id, namn, slug
och totalt antal för sökning och sidindelning. Plattformrollen ger inte bred
läsning av `organizations` eller medlemsdata; vanliga RLS-regler behålls.

### Klubbadministratörer och publik översikt

Systemadministratörer hanterar klubbadministratörer i alla klubbar via
`system_club_admins`, oberoende av klubbmedlemskap. De kan tilldela sitt eget
verifierade konto, bjuda in och ta bort administratörsrollen. Borttagning
bevarar klubbmedlemskap och övriga lagkopplingar; även sista administratören
kan tas bort av systemadmin och därefter återställas via systemvyn.

Inbjudningar finns i en privat RLS-tabell utan klientgrants. En ny inbjudan
ersätter äldre väntande länkar till samma adress i klubben. Accept kräver
verifierad adress från `auth.users`, rätt tokenhash, en aktiv och giltig
inbjudan samt att inbjudaren fortfarande är systemadmin. Mottagaren ser
klubbnamnet före accept. Transaktionen låser klubb före inbjudan, skriver
medlemsroll och audit och förbrukar token. Inga systemroller tilldelas.

Publika klubb-, sektions- och lagöversikter kan visas för en inloggad
ickemedlem via en cookie-fri klient med befintliga anon-grants. Den läser
bara publika metadata och publicerade aktiviteter. Kontot behålls i headern
och assistenten visas bara vid inloggning, även i publik vy. Saknade klubbar/sektioner ger 404 och
skickas inte till login, vilket förhindrar redirect-loopen för inloggade.

Administratörsinbjudningar börjar i `prepared`, som inte kan förhandsvisas
eller accepteras. Ett bekräftat och registrerat utskick övergår till
`pending`. Misslyckad eller avbruten statusregistrering lämnar länken
inaktiv; ett nytt utskick ersätter den förberedda inbjudan.

### Lagadministration inom sektion

`/o/[klubb]/s/[sektion]/admin/teams` använder samma `AppShell` och
`SectionTeamAdministration` som det syntetiska exemplet på `/components`.
Hantera lag nås från sektionsraderna i både klubb- och systemadministrationen
och från sektionens översikt för behöriga användare. Detta gäller även
klubbar med en enda sektion. Sektionens befintliga `section_admin`-roll,
klubbens `owner`/`admin` och plattformens `system_admin` kan skapa lag,
ändra namn/säsong och ta bort tomma lag. Rolltilldelning för sektionsadmin
har ännu inget gränssnitt.

Publika ID-uppslag löser rutten för systemadmin utan medlemskap; själva
administrationsunderlaget hämtas alltid genom ett autentiserat kommando.
Privata kommandon i `administration` verifierar klubb och sektion tillsammans.
Lagets disciplin ärvs från sektionen, och adressen bevaras vid redigering.
Sparande låser klubb → sektion → lag och auditerar ändringen. Borttagning
skyddas även vid direkt tabellåtkomst: en trigger kontrollerar alla FK-ankrade
lagdata (även historik och privata tabeller) samt lagets scope-bundna minnen.
Ingen aktivitet, medlem eller lagbehörighet skapas automatiskt med laget.

Lagadministrationens läsning hämtar FK-katalogen en gång per
`section_team_structure` och återanvänder listan för alla lag.
Borttagningskontrollen hämtar alltid aktuella referenser på nytt; ingen
beständig cache kan missa kopplingar från senare migrationer eller tillägg.
Hjälpfunktionerna är privata och tar inte emot referenslistor från klienter.

## Telegram-prototyp

Telegram skapar frysta meddelanden per mottagare och kallad person i samma
transaktion som köläggningen. Leveransordningen är Telegram → push → e-post.
Den godkända [web-pushspecen](specs/web-push.md) anger samma ordning för
aktivitetsändringar, inställningar, bemanning och närvaropåminnelser.
Minst en accepterad push stoppar reservmejl. Vid osäker acceptans efter
timeout tillåts reservmejl utan nytt pushförsök. Detta är målkrav;
kompletteringarna har inte implementerats eller live-verifierats här.
Privata kontokopplingar, engångsbevis och knappreferenser saknar klientgrants.
Knappsvar kontrollerar aktuell personåtkomst och aktivitetens livscykel under lås.
Gruppchattar får bara navigationslänkar, aldrig privata kallelser eller svar.
Vid köläggning sparas personurvalet per mottagare; snapshots får inte utökas till
andra syskon. Äldre köposter utan personurval ger en generell navigationsnotis.
Se [Telegram](telegram.md).


Telegrams kallelsepresentation delas mellan notifieringsworker och webhook.
Frysta meddelanden innehåller också disciplinnyckel och aktivitetskategori;
formatteringen använder aldrig aktuell aktivitet för att identifiera barnet.
Båda vägarna HTML-escapar verksamhetsdata och använder svenska datum utan
att konvertera redan frysta lokala tider en gång till. Svarskvittot och den
markerade knappen bygger endast på ett lyckat svar från `respond_telegram`.
Botens privata hjälpsvar leder till profilen via en vanlig länk utan
Telegram-identitet eller bevis. Kopplingen börjar först i den verifierade
inloggade användarens profil genom ett uttryckligt klick på Aktivera Telegram,
med samtyckestext vid knappen. Efter lyckat API-anrop öppnas den personliga
Telegram-länken direkt i samma flik; en reservlänk finns kvar. När användaren
återvänder hämtas status genom fokus-, pageshow- och visibilitychange-händelser.
Status hämtas automatiskt under väntan och stoppas vid aktiv koppling,
avmontering eller efter tio minuter. Vid utgång visas en ny
aktiveringsknapp och möjlighet att skapa en ny länk utan omladdning.

### Telegram som privat assistentkanal

Telegram-webhooken kan delegera privata frågor till `answerTeamAssistant` via
`telegram-assistant.ts`. En service-only RPC härleder kontot från verifierad
koppling och begränsar frekvens samt dubbletter. Dataverktygen använder ett
internt kortlivat användar-JWT och en klient med vanlig RLS. Service-klienten
överlämnas aldrig till assistenten. Grupper har en uttryckligt vald roll men
ingen verifierad komplett publik; därför körs inte assistenten i grupper.
Konfiguration, begränsningar och granskningsflöde finns i [Telegram](telegram.md).

## Kalenderns månadsurval

Familjekalendern har ett separat autentiserat `GET /api/me/calendar?month=YYYY-MM`.
Next använder användarens Supabase-session. `PersonalHome` och `TeamCalendar`
delar filter med agendan, som behåller sitt kommande urval.

Månadsgränserna är halvöppna i `Europe/Stockholm`; överlappande flerdagarsaktiviteter
inkluderas. Medlemskap prövas mot aktivitetens startdatum i föreningens tidszon,
inklusive avslutade medlemsperioder. Aktuell personåtkomst krävs fortfarande.
Ledarnas egna rader kan finnas utan kallelse. Ledaraktiviteter avskiljs från
barnens rader genom målgruppsmetadata, aldrig genom anmälningsstatus.

Filter lagrar endast person-/lag-ID:n i versionsmärkt localStorage per konto.
”Mina aktiviteter” samlar kontots egna personrelationer; personval och lagval
används i båda vyerna. Ingen synkronisering mellan enheter införs. Månadsanrop
avbryts vid byte; en äldre månad får inte ersätta den valda månadens resultat.
Ett misslyckat anrop ger fel och återförsök, inte en tom kalender.

Faktisk närvaro kommer från närvarorapporten och personposterna.
API-rutten och `AttendanceModal` delar svarsschemat i
`src/lib/activity-attendance.ts`. Vid en delrapport eller en återöppnad
rapport visar dialogen vilka personer som har okänd närvaro. Ledaren går
igenom hela listan före sparande.

En saknad rapport betyder okänt. Kalenderläsningen lämnar endast närvaro för
kontots aktuellt tillgängliga personer. Supabase-hjälparen för målgrupp lämnar
endast aktivitets-ID och klassificering inom aktuell föreningsåtkomst, aldrig
andra familjers kallelser.

Borttagning och inställning är separata kommandon. Skickade kallelser skyddas
även utan svar; servern kontrollerar detta under samma aktivitetslås som
utskick. Befintliga serie- och assistentanrop behåller sitt kontrakt men använder
samma skärpta regel. Se [kalenderspecen](specs/kalender-vy.md).

## Rotationsträning inom klubben

[Platser mellan lag](specs/aktivitetsplatser-mellan-lag.md) finns i
lagmenyn och på aktiviteten. Den tidigare adressen `/rotation` leder nu
till [arbetsytan](../src/components/rotation-workspace.tsx) för alla
aktivitetstyper. Flera tillfällen kan väljas i samma steg. Varje aktivitet
har en egen pott eller en kvot per inbjudet lag.

[Kommandot](../supabase/migrations/20261222030000_activity_place_commands.sql)
låser aktiviteterna i ID-ordning. Varje bekräftelse prövar lag,
gruppmedlemskap, befintliga kallelser, kapacitet och svarstid på nytt.
Om en plats tagits under tiden återställs hela ändringen. Reservationen
hör till en person och en aktivitet. Ett ja behåller platsen. Vid nej
eller uteblivet svar blir den tillgänglig för samma pott eller kvot.
Se [utskick och ersättare](scheduled-tasks.md#meddelanden-om-rotationsträning).

När arrangören [tar bort erbjudandet](../supabase/migrations/20261222090000_withdraw_activity_place_offers.sql)
avbokas alla aktiva gäster i samma transaktion. Varje reservation pekar
på den kallelse som skapades för gästen. Det gör att en ordinarie
kallelse för en spelare som också tillhör arrangörens lag kan ligga kvar.
Tidigare återbud och utgångna reservationer behåller sin historik.
Aktiviteten kan erbjudas igen med ett nytt erbjudande-ID.

I [familjens kalender](../src/data/personal-dashboard.ts) har reservation
och kallelse samma nyckel av aktivitet och person. Före utskicket visar
posten planerad tid. Efter utskicket svarar spelaren eller vårdnadshavaren
på den vanliga kallelsen. En ersättare kan ha en egen sista svarstid.
En gästplats innebär inget arbetspass. Se [bemanning](activity-duty-schedule.md).

### Urval och återkoppling

Webben och [MCP](mcp.md#aktivitetsplatser-mellan-lag) använder
[samma tjänst](../src/lib/activity-places-service.ts). Den skickar bara
ledarens fritext för strukturerad tolkning via AI SDK och `AI_FEED_MODEL`.
Modellen kan skilja mellan antal träningar och närvaroandel, ange
positionsönskemål eller prioritera den som stod över helgens match.
Regler som saknar stöd ger en fråga till ledaren.

[Urvalet](../src/lib/ai/place-selection.ts) beräknas på servern ur den valda
undergruppen. Tillfälliga instruktioner kommer först, sedan lagets policy
för typen och sist rättvis fördelning. [Historiken](../supabase/migrations/20261222040000_activity_place_reads.sql)
skiljer egna träningar från deltaganden, erbjudanden och återbud hos
andra lag i samma förening. Perioden räknas i kalendermånader i föreningens
tidszon. Förslagen inom en uttagning vägs in vid nästa tillfälle av samma
typ utan att sparas som deltagande. Vid okänd närvaro jämförs bästa och
sämsta möjliga placering. Ledaren avgör bara de platser där utfallet kan variera.

## Personlig iCalendar i Next

`GET /api/me/calendar.ics` hämtar pågående och kommande lagaktiviteter för
det inloggade kontot och dess barn. Kalenderappar kan i stället prenumerera
med en [privat länk](security-architecture.md#privata-kalenderlänkar-i-next).
Båda använder samma databasurval. Klientens lokala filter påverkar inte flödet.

I **Min profil → Integrationer → Prenumerera på kalender** hämtar
`CalendarSubscriptionSettings` länkens status på `/api/me/calendar/subscription`.
När användaren väljer **Skapa kalenderlänk** skapar `create_calendar_subscription`
en länk om kontot saknar en. Kontrollen och skapandet sker i samma databasoperation
så att en annan flik inte kan skriva över länken av misstag. Byte och avstängning
använder `set_calendar_subscription` efter bekräftelse. Hanteringen är fristående
från formuläret för personuppgifter.

En aktivitet ger en `VEVENT` med stabilt UID, start och slut i UTC samt titel
och plats. Aktiviteten är `TENTATIVE` tills kontot eller ett barn har en
skickad kallelse. En befintlig kallelse utan utskickstid räknas som skickad
direkt. Framtida utskick avslöjar varken kallelse eller svar.
Efter utskick är aktiviteten `CONFIRMED`. Varje obesvarad kallelse får
`ATTENDEE;PARTSTAT=NEEDS-ACTION` och ett ja ger `PARTSTAT=ACCEPTED`.
Nej utelämnas. Om alla kallade i familjen avböjt döljs hela aktiviteten,
även om ytterligare en familjemedlem tillhör laget utan kallelse.
En synlig inställd aktivitet får `CANCELLED`. Utkast och borttagna aktiviteter
ingår aldrig. Kalendern är skrivskyddad och svar lämnas i Förena.

En giltig kalender utan träffar har noll händelser. Databasfel, felaktigt
underlag eller fler än 20 000 personrader ger HTTP 503 för att undvika att
en kalenderapp ersätter tidigare innehåll med en ofullständig kalender.
