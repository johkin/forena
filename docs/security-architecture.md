# Säkerhetsarkitektur

Förena hanterar uppgifter om barn, vårdnadshavare, ledare och andra medlemmar.
Det kan även finnas personer med skyddade personuppgifter. Säkerhet och
integritet är därför en del av domänarkitekturen och inte enbart ett lager runt
applikationen.

Målet är defence in depth: ett fel i ett säkerhetslager ska inte automatiskt
innebära att information exponeras.

## Spelarutvärdering

Aktuellt ledarmedlemskap i laget med eget personkonto och föreningsmedlemskap
eller behörigheten `team.manage` ger läs- och betygsrätt. Endast `team.manage`
ger konfigurationsrätt. [Databasfunktionen](../supabase/migrations/20261221000000_player_evaluation.sql)
kontrollerar rättigheten igen efter låsning av laget. Varje skrivning kräver
aktuell revision. En bekräftad avstängning tar bort inställningar, mätpunkter
och betyg i samma transaktion. De privata tabellerna saknar klientgrants.
Träningsurvalet begränsas till aktuell trupp och inbjudna spelare för samma
lags träning. En inbjudan tillåter aldrig läsning av ett annat lags betyg.

## Grundprinciper

- Samla bara in personuppgifter som behövs för en konkret funktion.
- Ge varje användare minsta nödvändiga behörighet.
- Härled organisation och åtkomst från den autentiserade användaren; lita inte
  på ett organization-, team- eller person-id enbart för att klienten skickar det.
- Kontrollera behörighet i applikationslagret. RLS skyddar även direktåtkomst
  via Supabase.
- Logga säkerhetsrelevanta läsningar, inte bara ändringar.
- Använd inte produktionsdata i utvecklings- eller testmiljöer.
- Skicka minsta möjliga mängd persondata till externa tjänster, inklusive LLM.
- Behandla skyddade personuppgifter som en särskild säkerhetsklass.

## Dataklassning

Information bör klassificeras så att åtkomstregler kan uttryckas utifrån både
användarens roll och informationens känslighet.

```text
PUBLIC
  Publik klubb- och föreningsinformation.

MEMBER
  Information avsedd för föreningens medlemmar.

TEAM
  Lagets aktiviteter, deltagare och intern information.

PERSONAL
  Kontaktuppgifter, vårdnadshavarkopplingar och annan personlig information.

RESTRICTED
  Skyddade personuppgifter och annan information som kräver särskilt begränsad
  åtkomst.
```

Behörighetskontrollen bör därför utvecklas mot ABAC, med RLS för de kanaler
som ger klienter direkt databasåtkomst:

```text
WHO?       user, role, organization, section, team
WHAT?      data classification
WHY?       purpose / operation
CONTEXT?   normal access / elevated access / break-glass
```

## Separera identitet från verksamhetsdata

Domändata ska så långt som möjligt referera till opaka identifierare i stället
för att duplicera namn, personnummer, adress och kontaktuppgifter.

```text
                    Förena
                      |
             +--------+--------+
             |                 |
       domain data        Identity Vault
             |                 |
       activities etc.   identity/contact
             |           restricted data
             +---- opaque person_id ----+
```

En aktivitet behöver normalt känna till `person_id` eller `participant_id`,
inte personnummer eller bostadsadress. Identitetsuppgifter hämtas separat först
när den aktuella funktionen och användarens behörighet kräver det.

Det bör utredas om Identity Vault ska vara en logisk säkerhetsgräns i samma
databas eller en starkare fysisk separation. RESTRICTED-data ska inte spridas
till den vanliga domänmodellen.

### Personåtkomst

Godkänd målbild 2026-10-30, ännu inte implementerad genom specarbetet:
[Mitt konto](specs/mitt-konto.md) reglerar självservice för godkända
vårdnadshavare före 18 år och separat, återkallelig följaråtkomst efter
den myndigas godkännande per klubb. Följaråtkomst ger endast läsning av
publicerade lagmatchers tid, plats och resultat, inte personens kallelser,
svar, kommentarer, närvarohistorik eller skrivåtgärder. Förlorad
vårdnadshavaråtkomst tillåter inga fortsatta ändringar av barnuppgifter.
Sammankoppling av klubbarnas barnposter ger inte nya rättigheter och
ska inte härledas automatiskt från namn, födelsedatum eller e-post.

## Skyddade personuppgifter

Skydd får inte implementeras enbart som en flagga på en vanlig medlemsrad.
Systemet ska kunna begränsa vilka uppgifter som över huvud taget exponeras.

En ledare kan exempelvis behöva se att en spelare deltar och kunna initiera
kontakt via Förena utan att få tillgång till adress, personnummer eller privata
kontaktuppgifter.

När RESTRICTED-data verkligen behöver visas bör Förena stödja ett kontrollerat
break-glass-flöde:

```text
request restricted data
        |
step-up authentication / MFA
        |
purpose / reason
        |
authorization
        |
minimum necessary data
        |
security audit event
```

Åtkomst till RESTRICTED-data ska kunna följas upp. Auditloggen bör registrera
vem som läste vilken typ av uppgift, när, i vilket sammanhang och med vilket
angivet syfte, utan att själv duplicera den känsliga informationen.

Även indirekta uppgifter måste betraktas som potentiellt avslöjande. Lag,
skola, aktivitet, plats, familjerelationer, telefonnummer och kommande
aktiviteter kan tillsammans avslöja en persons identitet eller vistelseort.

## Multi-tenant-isolering

RLS är en viktig säkerhetsgräns men ersätter inte applikationsbehörighet.

```text
Browser
   |
Authentication
   |
Next.js / application layer
   |-- authorization / ABAC
   |-- domain rules
   |
Supabase
   |-- RLS
   |-- constraints
   +-- protected storage
```

CI ska innehålla negativa isolationstester. Exempel:

- användare i organisation A kan inte läsa organisation B,
- lagledare för F2016 kan inte automatiskt läsa F2015,
- gissade eller manipulerade UUID:n ger inte åtkomst,
- API-routes kan inte kringgå RLS,
- Storage-filer följer samma tenant- och behörighetsmodell,
- RESTRICTED-data kräver uttrycklig förhöjd behörighet.

Dessa tester är säkerhetskrav och ska köras kontinuerligt.

## AI och externa modeller

AI får inte ha direkt databasåtkomst. AI använder strukturerat kontext som
byggts av Förena efter vanlig behörighetskontroll.

Feed-ranking behöver normalt inte känna till en persons riktiga identitet:

```json
{
  "signal": "ACTIVITY_SOON",
  "participant": "child-42",
  "startsInHours": 22,
  "userRelationship": "guardian"
}
```

Grundregeln är att personuppgifter inte skickas till extern LLM om den aktuella
funktionen inte behöver dem. RESTRICTED identity data skickas aldrig till extern
LLM som standard.

AI-kontext ska vara:

1. behörighetsfiltrerat,
2. dataminimerat,
3. strukturerat,
4. kortlivat,
5. möjligt att auditera på metadata-nivå.

Provideravtal, lagringspolicy, geografisk behandling och eventuell användning av
kunddata för modellträning måste granskas innan riktiga medlemsuppgifter skickas
till en extern AI-provider.

## Notiser, e-post och dokument

Pushnotiser och e-post kan exponera information utanför Förena, exempelvis på en
låsskärm. För känsliga sammanhang ska notisen därför kunna vara generell:

```text
Du har ny information om en aktivitet i Förena.
```

Detaljer visas efter autentisering i applikationen.

Dokument och bilder ska använda åtkomststyrd lagring och kortlivade signerade
länkar där det är lämpligt. Uppladdade bilder bör saneras från metadata som GPS-
och annan EXIF-information när sådan metadata inte uttryckligen behövs.

## Autentisering och sessionssäkerhet

Service workern lagrar endast den kontofria statiska `/offline.html` och ikonen.
Personliga dokument, API-svar och RSC-payloads sparas aldrig i Cache Storage.
Offline-navigation visar den generiska sidan, oavsett föregående konto eller
utloggning. `forena-v3` rensar äldre Förena-cacher (inklusive den tidigare
cachade rotadressen) innan den tar kontroll över öppna appfönster. Uppdateringen
måste först installeras online; en redan offline enhet kan inte få den nya
workern och rensningen förrän den återansluter. Inga privata offline-data stöds.

TanStack Query håller översiktens uppgifter i minnet med separata nycklar
per konto. Cachen får aldrig sparas beständigt eller delas mellan serveranrop.
Den töms vid utloggning, kontobyte, fel konto i svaret och HTTP 401 eller 403.
Mellan flikar skickas bara en signal om vilka uppgifter som behöver förnyas.
Servern verifierar session och aktuell åtkomst vid varje anrop. API-svaren
med lag, agenda och kalender använder `Cache-Control: private, no-store`.

Inför pilot med riktiga användare bör minst följande finnas:

- MFA eller passkeys för privilegierade roller,
- stöd för step-up authentication för särskilt känsliga operationer,
- kortlivade och revokerbara sessioner,
- säkra HttpOnly/Secure/SameSite-cookies,
- rate limiting och skydd mot credential stuffing,
- CSRF-skydd och strikt Content Security Policy,
- möjlighet att snabbt återkalla användarsessioner och andra credentials.

Supabase service-role credentials och motsvarande privilegierade nycklar får
aldrig exponeras i browsern.

## Miljöer och drift

Produktion, test och utveckling ska vara separerade. Produktionsdatabaser och
backuper får inte kopieras till utvecklingsmiljö som bekvämlighetslösning.
Tester använder syntetiska personer.

Driften bör ha:

- krypterade och åtkomstkontrollerade backuper,
- secret scanning och dependency scanning i CI,
- loggning och larm för misstänkta åtkomstmönster,
- larm för ovanligt stora medlemsregisterläsningar,
- möjlighet att snabbt begränsa eller stänga komprometterade konton,
- definierad incidenthantering,
- regelbunden återställningstest av backup,
- säkerhetsgranskning och penetrationstest före bred lansering.

## Personnummer, LOK-stöd och dataminimering

Förena behöver kunna hantera fullständigt personnummer när det finns ett
konkret verksamhetskrav, särskilt för underlag och rapportering av LOK-stöd.
Dataminimering innebär därför inte att personnummer alltid kan undvikas, utan
att uppgiften isoleras och endast används av de funktioner som behöver den.

Personnummer ska behandlas som identitetsdata i Identity Vault och inte vara en
vanlig egenskap som sprids genom domänmodellen. Aktiviteter, kallelser,
närvarolistor, cafépass, den personliga feeden och AI-funktioner ska normalt
arbeta med opaka `person_id` och inte läsa personnummer.

Ett LOK-flöde kan däremot ges en särskild, snäv behörighet:

```text
LOK-underlag / rapportering
        |
authorized application service
        |
Identity Vault ---- personnummer
        |
attendance / activity data
        |
LOK-underlag
```

Vanliga användare behöver inte få se personnumret bara för att Förena behöver
lagra det. UI:t bör där det är möjligt visa exempelvis att en persons identitet
är verifierad eller att nödvändiga LOK-uppgifter finns, utan att exponera själva
personnumret.

Personnummer bör skyddas med applikations- eller fältnivåkryptering så att ett
rent databasläckage inte automatiskt exponerar klartextvärden. Krypteringsnyckeln
ska hållas separat från databasen och åtkomst till dekryptering ska vara
begränsad till uttryckligen behöriga tjänster och operationer. Exakt
nyckelhantering och krypteringslösning ska beslutas innan verkliga personnummer
lagras.

För personer med skyddade personuppgifter ska vanliga användare inte heller
behöva se skyddsstatus eller orsaken till att vissa uppgifter är begränsade.
LOK-funktioner och andra uttryckligen behöriga processer kan hantera nödvändig
identitetsinformation utan att den exponeras i den normala användarupplevelsen.

Varje personfält ska fortfarande kunna motiveras utifrån en produktfunktion.
Bostadsadress, historiska kontaktuppgifter och andra uppgifter ska inte samlas in
enbart för att de kan vara användbara senare.

Information som inte lagras kan inte läcka från Förena, och information som
måste lagras ska hållas inom minsta möjliga säkerhets- och behörighetsgräns.

## Säkerhet före pilot

Följande betraktas som blockerande säkerhetsarbete innan pilot med verkliga
medlemsuppgifter:

- [ ] Definiera dataklassningen PUBLIC/MEMBER/TEAM/PERSONAL/RESTRICTED
- [ ] Definiera Identity Vault och separationen mellan identitet och domändata
- [ ] Definiera kryptering och separat nyckelhantering för personnummer
- [ ] Begränsa personnummer till särskilt behöriga identitets- och LOK-flöden
- [ ] Definiera särskild modell för personer med skyddade personuppgifter
- [ ] Implementera och testa tenant-isolering och RLS med negativa tester
- [ ] Inför central applikationsbehörighet ovanpå RLS
- [ ] Inför audit av läsningar av RESTRICTED-data
- [ ] Inför step-up/break-glass för särskilt känslig åtkomst
- [ ] Inför AI-dataminimering och regler för extern LLM
- [ ] Säkra Storage, dokument och signerade länkar
- [ ] Definiera säker notis- och e-postpolicy
- [ ] Inför secret/dependency scanning och säkerhetslarm
- [ ] Definiera incidenthantering och återkallning av sessioner
- [ ] Genomför säkerhetsgranskning och penetrationstest före bred lansering

## Fortsatt arbete

Den här arkitekturen ska hållas synkroniserad med datamodell, RLS-policyer,
AI-arkitektur och roadmap. Nya funktioner som introducerar personuppgifter ska
beskriva vilken dataklass de använder och varför informationen behöver lagras.

## MCP-åtkomst

Beslutad målmodell 2026-11-16, ännu inte implementerad:
[MCP-specens K-017–K-024](specs/mcp-koppling.md#krav) kräver uttrycklig
`McpAccess` med scope, verksamhetsåtkomst och resursbindning. Samma deklaration
ska styra listfilter och anropsauktorisering med befintliga domänkontroller
bevarade. Paketverktyg kräver dessutom rätt disciplin och effektivt aktiverad
capability för samma behöriga lag. Utan lagavgränsning räcker minst ett sådant
lag för listning; varje anrop kontrollerar sitt konkreta mål på nytt även efter
återkallning eller inaktivering.

På `/api/mcp` kontrollerar Next värd och origin samt OAuth-tokenens
signatur, giltighet, utfärdare och resurs. Token måste stämma med ett
lagrat samtycke för användaren och klienten. En webbkaka eller en
Supabase-token ensam ger ingen MCP-åtkomst. Verktygen använder den
inloggades Supabase-session och kontrollerar aktuell behörighet för
den begärda operationen. Ett tidigare sökresultat ger ingen åtkomst.

För aktivitetsändringar krävs granskning och ett uttryckligt godkännande
i Förena. Intern närvaro kan sparas på uttrycklig begäran med separat
skrivbehörighet och `attendance.manage`. Se [MCP-servern](mcp.md)
för regler per operation och [anslutningsguiden](mcp-chatgpt.md) för
konfiguration, samtycke och lagring.

## Aktivitetsdeltagare över laggränser

Klubbens namnsökning kräver `invitation.manage` för målaktivitetens lag och
returnerar endast person-ID, namn, aktuella lagnamn och rollförslag. Den ger
inte tillgång till andra lags kallelsesvar, kontaktuppgifter eller historik.
Sökningar loggas med aktivitet och antal träffar, utan söksträng eller namn.
Samma förening verifieras igen i det atomära skrivkommandot. En aktivitetsroll
skapar aldrig medlemskap eller åtkomstprofil. Familjens svarsrätt består.

En trigger skyddar kallelsens identitet och nya deltagarmetadata mot ändring
av familjer via Data API. Arbetsuppgift måste tillhöra aktivitetens lag och
förening; genomförande kräver ett påbörjat, ej inställt arbetspass. Namnkatalogen
har RLS, explicita grants och saknar direkt uppdaterings-/raderingsrätt för
klienter, så tidigare historik kan inte oavsiktligt döpas om eller raderas.

Bemanningsschemats tabeller saknar direkta klientgrants. RPC:er filtrerar
familjeidentiteter, verifierar rätt att boka för personen och låser aktiviteten
under varje ändring. Förslag gäller specifika platsrevisioner och kan inte
återanvändas mot senare tilldelningar. Se [bemanningsschema](activity-duty-schedule.md).

Den planerade namn- och kontaktvisningen preciseras i
[Arbetspass och bemanning](specs/arbetspass-och-bemanning.md). Specen skiljer
aktiva lagmedlemmar och deras registrerade målsmän/ombud samt behöriga ledare
från personligt kallade gäster utan lagrelation. De senare ska fortsatt inte
få andra familjers namn eller kontaktuppgifter. Den beslutade läsinsynen ger
inte rätt att ändra andra familjers bokningar. I dag anonymiserar appen uppgifterna.

Assistentens uppgiftsverktyg har bara läsning och förhandsgranskning. Masskapande
bekräftas via autentiserat serveranrop; databasen verifierar `invitation.manage`,
exakt lag/aktivitetsurval, framtida start och snapshot under aktivitetslås.
Ett främmande, inställt eller inaktuellt tillfälle stoppar hela transaktionen.
Idempotenskvitton ligger i en privat RLS-tabell utan klientgrants. Livscykeltriggern
ändrar endast lokala uppgifter och auditerar tidigare bokningar; den ger inte
nya rättigheter till import eller kallelsesvar. Matchurval läser bara aktivitetens
venue från aktuell disciplin, aldrig kaptens-/deltagarvärden eller familjenamn.

Bemanningsändringar och fördelningsförslag använder explicita lagbehörigheter,
aktivitetslås och revisionskontroller. Statistik lämnas bara till ledare för
aktuellt lag och räknar enbart dess genomförda uppgifter. Den tidigare
kommandofunktionen ligger privat utan klient-EXECUTE så att inaktiverade platser
inte kan nås via en äldre RPC. Notifieringsköer skapas i samma transaktion som
ändringen, dedupliceras per händelse och mottagare och innehåller inga andra
familjers namn. Avbokning sparar tidigare platser i audit-loggen.

## Lagets kontaktlista

`team_contact_directory` ger en avgränsad kontaktlista till inloggade
föreningsmedlemmar med aktuellt eget lagmedlemskap, aktuell målsmanskoppling
till lagmedlem eller `roster.manage`. Andra lag och anonyma besökare nekas.
Listan innehåller namn, lagroller, ledarens e-post och målsmännens namn,
e-post och registrerade telefonnummer. Spelares konto-e-post, användar-ID,
födelsedata och kallelsesvar ingår inte. Befintlig RLS för person- och
målsmanstabeller breddas inte. Läsningar auditeras utan kontaktdata.

## Assistentens kallelser mellan lag

Kallelseläsningen kräver `invitation.manage` för både källag och mottagarlag i
aktuell klubb, verifierat vid varje anrop. Den använder användarens Supabase-klient
med RLS, organisationsfilter och minimerade kolumnurval. Person-ID används endast
internt för summering; modellen får antal och aktivitetsinformation, inte
kontaktuppgifter eller svarskommentarer. En familjs åtkomst till sitt barns
kallelse ger inte åtkomst till ett fullständigt lagantal. Nekad åtkomst och
misslyckad läsning rapporteras som fel, aldrig som noll kallade.

## Assistentens aktivitetshistorik

Historikverktygen kontrollerar lagbehörighet vid varje anrop. Träning och match
kräver `attendance.manage`; arbetspass kräver `invitation.manage`. Assistenten
kan bara välja tillåtna lag i aktuell klubb. RPC:n verifierar också behörighet
själv. Kontaktuppgifter, födelsedata, svarskommentarer och konto-ID skickas inte
till modellen. Historiska lagnamn hämtas inom samma klubb, och mottagarlagets
händelser ger inte åtkomst till andra lags aktivitetshistorik. Läsningar
auditeras med period och kategori, utan namn eller resultatdata.

Svaret skiljer rapporterad närvaro, oregistrerad närvaro, obesvarad/ja/nej-kallelse
och genomförda arbetsuppgifter. Saknad rapport är okänd närvaro. Högst 200
poster returneras med totalantal och `truncated`; assistenten måste redovisa
begränsningen. Det finns ingen skrivfunktion eller automatisk kallelse.

## Verifiering före ansökningsgranskning

Ansökningar med `review_status = draft` och deras målsmän är osynliga även för
kansliet genom RLS. Gamla publika `submit_membership_application` är återkallad
för `anon` och `authenticated`; serverns RPC:er kan endast köras med service role.
Verifieringsbevis och källa kan inte ändras av kansliet genom tabell-UPDATE.
Servern härleder identiteten från verifierad session. Undantaget för befintliga
medlemmar kontrolleras mot `auth.users.email_confirmed_at`, adress och faktisk
föreningstillhörighet; inga användarredigerbara metadata används.

256-bitars slumpmässiga verifieringstoken skickas endast via mejl. Databasen
lagrar SHA-256-hash, giltighetstid, förbrukning och ersättning; tabellen har RLS
utan klientpolicyer eller klientgrants. Länkförbrukning och omskick låser ansökan
före token för att undvika samtidiga verifieringar/rotationer. Utskicksgränserna
serialiseras gemensamt över alla föreningar. Omskick ger samma publika svar för okänd ansökan,
fel adress och överskriden gräns. Verifieringssidan skickar ingen Referer och är
markerad för att inte indexeras. Mejlet innehåller inga barnuppgifter och loggar
innehåller inte token, mejladress eller mejlleverantörens svarskropp.

Verifiering visar tillgång till målsman 1:s adress, inte identitet eller att andra
uppgifter är riktiga. Målsman 2 verifieras fortfarande separat vid aktivering
efter kansliets godkännande. Äldre ansökningar undantas för att bevara redan
påbörjad granskning och får tydlig markering om saknat verifieringsunderlag.
Service role krävs nu även för att spara den publika ansökan. Konfigurera
`SITE_URL` till appens kanoniska adress och behåll `RESEND_API_KEY` och
`RESEND_FROM_EMAIL`; inga nya hemligheter behövs.

### Gemensam budget för verifieringsmejl

`prepare_membership_application_verification` reserverar utskicket i samma
transaktion som token. Både nya ansökningar och omskick delar ett rullande tak
på **100 verifieringsmejl per timme för hela installationen**. Varje mottagare
har dessutom en minuts spärr mellan utskick och högst tre per timme över alla
föreningar. Gränserna kan inte multipliceras genom byte av klubb, mottagare,
appinstans eller nya ansöknings-ID:n. Ett globalt transaktionslås serialiserar
kontroll och reservation; det hålls inte under nätverksanropet till Resend.
Misslyckade leveranser och ersatta/förbrukade länkar räknas också i budgeten.
Inga klientuppgivna gränsvärden eller IP-adresser används. Taket är ett medvetet
kostnads-/missbruksskydd; en eventuell höjning görs genom en granskad migration.
Vid fullt tak skickas inget mejl och inga länkar ersätts. Ett nekat nytt inskick
rullar tillbaka hela ansökan. Omskick behåller sitt generiska publika svar.

### Driftsättning och återställning av verifieringsflödet

Detta är en inkompatibel ändring för appversioner före verifieringsflödet:
den tidigare appen anropar `submit_membership_application` med en klientroll
som migrationen avsiktligt återkallar. Att enbart återställa den äldre appen
återställer därför inte ansökningsfunktionen.

1. Verifiera i CI både hela migrationskedjan och appbygget. Kontrollera före
   produktionskörning att service-nyckel, Resend-konfiguration och `SITE_URL`
   finns i servermiljön. Förbered den verifierade appversionen före cutover.
2. Planera ett kort underhållsfönster för publika medlemsansökningar. Vid behov
   blockeras tillfälligt POST till ansöknings- och verifieringssidorna i driftens
   ingress/firewall. Den gamla appen är inte kompatibel mellan migration och
   appbyte; lova inte att inskick fungerar under detta intervall. Övriga
   medlems-/lagfunktioner berörs inte av dessa RPC-ändringar.
3. Kör det befintliga `Deploy production`-flödet: databasjobbet applicerar
   migrationer innan appjobbet publicerar bygget. Verifiera efteråt i avsedd
   testmiljö att en anonym ansökan sparas osynligt, att bara mejlets bekräftelse
   visar den för kansliet och att omskick respekterar budgeten. Ta sedan bort
   eventuell tillfällig blockering.
4. Om apppubliceringen misslyckas efter migrationen, behåll service-only-grants
   och draft-isolering. Rätta felet och kör deployjobbet igen med en kompatibel
   verifieringsversion. Återställ inte offentligt EXECUTE och gör inte utkast
   synliga för att få den äldre appen att fungera.
5. Efter cutover kan appen bara återställas till en version som fortfarande
   använder verifieringsflödets server-RPC:er. Budgetmigrationen är kompatibel
   med första verifieringsversionen (`8eb9d37`). Behöver annan äldre funktionalitet
   återställas, backporta den med verifieringsadaptern bevarad och kör CI innan
   publicering. Inga nedmigrationer eller raderingar av sparade ansökningar,
   token eller verifieringsbevis ingår i återställningen.

## Assistentens medlems- och uppdragsverktyg

Klubb- och sektionsverktygen verifierar föreningsmedlemskap och `roster.manage`
för varje läst lag vid varje anrop. Arbetsytans serverhämtade laglista begränsar
modellens lagval. Alla läsningar använder användarens klient med RLS och explicita
organisationsfilter; inga grants eller policyer breddas. Partiell lagåtkomst
redovisas med omfattning och får inte beskrivas som en total för klubben.
Läsningar sidindelas med exakt radantal och stabil sortering; fel eller för stort
underlag ger okänt resultat, aldrig noll.

Summering läser inga namn. Listor returnerar högst 200 person/lag-poster med
visningsnamn, medlemsroll och aktuella uppdrag; person-ID används internt.
Kontaktuppgifter, konto-ID, födelsedata, målsmanskopplingar och svar ingår inte.
Saknade personuppgifter under RLS ger fel i stället för en ofullständig lista.
Läsningar loggas på servern med verktyg, användare, organisation och antal utan
namn, söktext eller resultatdata.

## Disciplinvärden

`private.discipline_values` har RLS och saknar klientgrants. Säkerhetsdefinierad
RPC med tom `search_path` härleder klubb från lag, verifierar sektion/disciplin,
objekt och hanteringsbehörighet även för läsning. Schemat valideras i databasen
och lagkaptensval kontrolleras mot aktuella spelarmedlemskap eller accepterade
spelarinbjudningar. Revision hindrar överskrivning från inaktuella formulär.
Klientens klubb-ID eller kandidatlista används aldrig som behörighetsunderlag.
Lagringens sammansatta nycklar kontrollerar även klubb/lag för objektankaren.
Fotbollens kaptensurval lagras i aktivitetens JSON och döljs tillsammans med
kaptensreferensen för redaktörer utan kallelsebehörighet.

Kallelseanknutna fotbollsuppgifter kräver dessutom `invitation.manage`: kandidatlistor
från matchen, lagkapten och deltagarnas matchuppgifter. Utan denna behörighet
returneras tomma matchlistor och lagkapten/källa döljs. Direkta försök att läsa
deltagaruppgifter eller ange en lagkapten nekas innan spelarurval kontrolleras.
Övriga matchfält kan fortfarande ändras med `activity.manage`; den dolda
lagkaptenen och dess källa bevaras vid sådan skrivning utan svarskontroll.

## Matchtruppsnotiser

`notification_outbox` kan läsas via Data API av den inloggade mottagaren. För
`team_size_shortage` räcker inte radens `user_id`: RLS kräver aktuell
`invitation.manage` och aktiv laganknytning för aktivitetens klubb/lag. En privat,
auth-bunden policyfunktion gör denna kontroll utan att öppna ett publikt RPC för
medlemsdata. Mottagarbehörighet kontrolleras när uppgiften beslutar om köläggning.
Leveransen omprövar inte beslutet: redan beslutade meddelanden kan skickas efter
ett senare behörighetsbyte. API-läsning kräver fortfarande aktuell behörighet.
Schemalagda uppgifter har RLS, saknar klientgrants och körs bara via service role.


Den generella disciplin-RPC:n härleder paketidentitet från den behörighetskontrollerade sektionen och validerar installerade JSON-scheman. Händelsekö, paketmanifest och schemalagda operationer är privata med RLS och utan klientåtkomst. Claim/apply/fail-RPC:er är endast för service role. Lease-token och revisionskontroll begränsar återförsök. Notifieringsmottagarnas aktuella behörighet kontrolleras vid köläggningen; leverans och transportåterförsök kontrollerar inte affärsbehörighet.


Disciplinernas bakgrundsarbete är begränsat till 500 utvärderade kontexter per
arbetarkörning, även när ingen ger en notifiering. Service-RPC:n
`claim_capability_contexts` väljer högst 100 åt gången och sparar nästa möjliga
utvärderingstid på regeln. Äldst väntande arbete väljs först; fortsättning kräver
inte en cursor som börjar om från samma första sida. Aktuell disciplin filtreras
innan spelarantal räknas. Ingen spelarbristlogik har flyttats till SQL.

Varje aktivitetsändring får en serverägd generation. Förslaget bär generation,
disciplin och version; enqueue verifierar dem under aktivitetslåset samt att
operationen fortfarande väntar och att inga äldre livscykelhändelser återstår.
Inaktuella förslag avvisas utan checkpoint eller outbox-rad. Kallelsesvar och
mottagarbehörighet kan fortfarande ändras efter beslutet; färdiga outbox-meddelanden
omprövas inte.

En lagkö tillåter högst 500 nya händelser per minut och 2 000 obehandlade
händelser. Kontrollen serialiseras per lag och avvisar hela aktivitetsändringen
om gränsen nås; redan mottagna händelser tappas inte eller slås ihop. Databasen
rensar behandlade händelser efter sju dagar och endast `discipline_activity.handled`
audit efter 30 dagar, i begränsade batcher. Rensning sker vid händelseclaim och
via ett dagligt cron-jobb. Väntande/misslyckade händelser, disciplinvärden och
beständiga notifieringscheckpoints bevaras. Lagflytt stöds inte av denna ändring.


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

### Kallelsesvar efter inställning eller slut

Befintliga person-/målsmans- och lagbehörigheter i RLS gäller fortfarande.
Livscykeln kontrolleras för ändrade svarsfält, så historiska roll- och
arbetsuppgiftsändringar kan behålla sina egna integritetskontroller. API:t gör samma kontroll för ett begripligt
409-svar; en saknad/otillgänglig kallelse ger inte framgång.

En privat trigger låser aktivitetsraden `FOR SHARE` vid ändring av svar,
kommentar eller svarstid. Inställning och tidsändring måste därför vänta på
skrivningen, eller göra att svaret nekas om de hunnit före. Kontroll mot
`clock_timestamp()` görs efter låset, även om transaktionen startade före slut.
Triggern skyddar också skrivningar som kringgår RLS. Den använder en privat
definer enbart för att låsa raden utan att ge målsmän aktivitetsbehörighet;
extern exekvering är indragen. Leveransmetadata och nya historikrader påverkas
inte av triggern. Närvarorapportering har sitt separata ändringsflöde.

## Administration av klubbadministratörer

Systemrollen auktoriserar hantering av klubbadministratörer oberoende av
klubbmedlemskap. Varje kommando i det privata administrationsschemat
kontrollerar aktuell `auth.uid()` och plattformroll. Listan exponerar enbart
administratörernas e-post, konto-id och klubbroll samt inbjudningsstatus.

Inbjudningar lagrar endast hash av 32 slumpbyte och är bundna till klubb och
verifierad `auth.users.email`. E-post eller andra fält i användarredigerbar
JWT-metadata används inte för auktorisering. Rätt konto krävs även för
inbjudans förhandsvisning. Förbrukade, avbrutna, utgångna och misslyckade
inbjudningar kan inte accepteras; avbruten systemroll hos inbjudaren stoppar
accept. Borttagning av klubbroll avbryter väntande inbjudningar till kontot.
Alla rolländringar auditeras utan token eller innehållet i mejlet.

Publik fallback använder en separat klient utan session eller service key,
och exakt de kolumner som redan är tillåtna för anon. Medlems-/spelaruppgifter,
kallelser, närvaro och disciplinförval ingår inte. Auth-klienten används
fortsatt för den egna medlemsrollen. Publikt saknade sidor ger 404.

Förberedda inbjudningar är inte accepterbara. Först när mejlleverantören
bekräftat utskicket och detta skrivits till databasen blir länken aktiv.
Timeout eller avbrott före denna skrivning lämnar en inaktiv länk, även om
kompensationen som markerar utskicket misslyckat fallerar. Omskick kan
återställa flödet genom en ny inbjudan; den gamla avbryts atomärt.

## Sektionsavgränsad lagadministration

Lagkommandon kräver autentiserad användare samt `section_admin` för målsektionen,
`owner`/`admin` för målklubben eller `system_admin`. Klubb/sektion och
klubb/sektion/lag verifieras på nytt vid varje kommando; klubb-ID i formuläret
ger aldrig behörighet till en annan sektion. Målsmän, sektionsredaktörer och
lagadministratörer får inte strukturbehörighet. Systemadmin behöver inget
klubbmedlemskap och får endast lagmetadata genom dessa RPC:er.

Exponerade wrapper-funktioner är security invoker; privilegierad logik ligger
i `administration` med tom `search_path` och explicit auth-kontroll.
Anonyma saknar EXECUTE och interna skyddsfunktioner saknar klientgrants.
Befintlig RLS/grants för lag och medlemsdata breddas inte. Sparande/radering
auditeras. Radering av lag med FK-ankrad data eller lagminnen stoppas av
en privat trigger, även genom klubbadministratörens direkta tabellgrants.

## Telegram

`telegram_connections.telegram_id` klassas som PERSONAL och lagras för verifierad
privat leverans och avsändarkontroll; `telegram_groups.chat_id` klassas som TEAM
och lagras för att styra gruppens navigationssvar till rätt lagkoppling.
Snapshots i `messaging.telegram_invitations` klassas som PERSONAL eftersom de
kopplar ett barns namn till lag, aktivitet och tider; de lagras för rätt kallelse,
återförsök och svarskoppling, och skickar endast minsta information som behövs
för att förstå och besvara kallelsen, ett barn per meddelande.

Webhookens separata hemliga header verifieras före serviceklienten skapas.
Privata kontokopplingar kräver verifierat inloggat konto, samtycke och ett
256-bitars engångsbevis giltigt i tio minuter. Bara dess hash lagras. Telegrams
privata chatt-ID måste vara samma som avsändarens ID; användarnamn används inte
som identitet. Aktuell person-/målsmansrelation kontrolleras vid varje knapptryck.
Gamla kallelser, återleveranser och äldre update-ID:n får inte ändra ett senare
svar. Avstängning tar bort knappreferenser och gruppkopplingar samt förbrukar
väntande bevis. En återanslutning återupplivar inte gamla knappar.

Gruppkoppling kräver aktuell `roster.manage` hos bevisägaren, samma kopplade
Telegram-avsändare och administratörsstatus i Telegram-gruppen. Botens
administratörsroll behövs för att säkert kontrollera den senare. Ett chatt-ID
kan inte ersätta en annan lagkoppling med en ny länk. Borttagen ledarbehörighet
stoppar gruppens svar tills gruppen kopplas om. Gruppkommandot delar enbart en
länk; inloggning och RLS gäller när den öppnas. Fritext i grupper och anonyma
administratörskommandon ignoreras. Privat fritext kan vid separat aktivering
behandlas av lagassistenten efter kontokontroll, se Telegram-assistent nedan.
Telegram-hemligheter, användar-ID:n och leverantörens svarskroppar loggas inte.


Botens kopplingshjälp länkar till `/profile#telegram` utan Telegram-ID eller
identitetsbevis. Profilen ignorerar och rensar äldre `telegram`-parametrar före
inloggning. Klienten skickar inga sådana parametrar vid samtycke; inställnings-
API:t kan inte välja en Telegram-mottagare utifrån inkommande kopplingsdata.
Ett färskt 256-bitars engångsbevis skapas först för det verifierade inloggade
kontot efter samtycke. Den tydligt beskrivna knappen Aktivera Telegram lämnar
samtycke endast vid ett uttryckligt klick; sidladdning eller ett hjälpsvar
aktiverar ingenting. Efter lyckat sparande öppnas den personliga länken direkt
i användarens Telegram-chatt. API:t kräver fortfarande `consent: true`.
Den tidigare signerade länken och `B1:`-callbacken har tagits bort. Ett gammalt
eller vidarebefordrat botbevis kan inte utlösa en koppling eller ett utskick
till bevisets ursprungliga avsändare. Befintliga kvittenser, tidsgränser och
avstängningsregler gäller. Privat fritext ger enbart kopplingshjälp utan
administrativ databasåtkomst; innehållet lagras inte eller tolkas som instruktioner.

## Telegram-assistent

Privata frågor kräver hemlig webhookheader och en aktuell verifierad
Telegram-koppling till ett aktivt konto. Endast service_role kan anropa
identitets- och deduplicerings-RPC:erna. Frågetext kan aldrig välja användare.
Assistentens dataläsningar sker med ett två minuter giltigt authenticated-JWT
och samma RLS samt lagkontroller som webbappen, aldrig med service_role.
Signeringsnyckeln är en separat serverhemlighet som måste matcha projektets
aktiva Supabase-nyckel. Identiteten omprövas efter generering före leverans.
Grupproll är en explicit konfiguration, inget bevis för deltagarnas rättigheter;
grupptext och gruppkommandot `/ask` skickas därför inte till modellen.
Utkast bekräftas i Förena. Se [Telegram](telegram.md) för aktivering och gränser.

## Kalenderns historik och närvaro

Månadsurvalet kräver samma aktuella session och personåtkomst som översikten.
Ett tidigare medlemskap med giltiga datum får ge historiska aktiviteter, men
återkallad personåtkomst stoppar även historikläsning. Backendens kalender får
endast lämna närvaro för de personer kontot uttryckligen får företräda.
Klientens person-/lagfilter och sparade ID:n är aldrig behörighetsunderlag.
Supabase-läsningen använder användarens klient, RLS och personavgränsade
närvarofrågor; ingen service-nyckel används. Målgruppshjälparen lämnar endast
aktivitets-ID och ledarklassificering inom autentiserad föreningsåtkomst.

Borttagning efter kallelseutskick stoppas under aktivitetslåset, oberoende av
om någon svarat. Inställning bevarar kallelser, svar och historik.
Servern kontrollerar aktuell utskicksstatus och behörighet vid varje
ändring. Kontoseparerade filter i localStorage innehåller endast person-
och lag-ID:n och ger ingen dataåtkomst.

Närvarodialogen läser och sparar via `/api/activities/{activityId}/attendance`.
Båda anropen kräver `attendance.manage` för aktivitetens lag.
`read_activity_attendance` avgränsar deltagarlistan. Dialogen skickar
`reportedAt` och `rosterVersion` vid sparande så att ändringar av rapporten
eller deltagarlistan upptäcks. `replace_activity_attendance` kontrollerar
behörighet igen under aktivitetslåset. Den nekar en helrapport för en
framtida eller inställd aktivitet och om ledaren saknar åtkomst till någon
deltagare. Rapport och markeringar sparas i samma transaktion.

## Rotationsträning

[Erbjudanden och reservationer](../supabase/migrations/20261222020000_activity_places.sql)
ligger i privata tabeller med RLS utan direkta klienträttigheter.
Ledarfunktionerna kräver inloggning, medlemskap i föreningen,
`team.view` och `invitation.manage`. Ändringar loggas med lag och
åtgärd utan fritext eller kopior av enskilda svar. De gamla
veckokommandona är stängda för klienter.

- Arrangören erbjuder platser på egna publicerade aktiviteter till andra
  lag i samma förening. Det inbjudna laget ser sin kvot och sina spelare.
  Delad tillgång till en pott ger ingen tillgång till andra lags trupper
  eller interna policyer. En krock visar den egna spelarens tider.
- Bara arrangören får dra tillbaka ett erbjudande. Databasen låser
  aktiviteten, erbjudandet och de berörda kallelserna och kontrollerar att
  de aktiva gästerna är exakt de som ledaren har granskat. Ett gammalt
  erbjudande-ID kan varken användas för nya bokningar eller för att ta
  bort ett nytt erbjudande. Loggen innehåller aktivitetens och erbjudandets
  ID samt antalet avbokningar. Via MCP krävs även `rsvp.invitees`.
- Urval kräver dessutom `attendance.manage`. Endast sammanställda värden
  för aktiva spelare i vald undergrupp hämtas till urvalet. Modellen får
  ledarens text. Namn och närvarouppgifter från truppen stannar i Förena.
  [MCP](mcp.md#aktivitetsplatser-mellan-lag) kontrollerar samtycken och
  sparar ett kvitto i samma transaktion som ett godkännande.
- `my_activity_places` ger bara reservationer för spelaren och dennes
  registrerade vårdnadshavare. En reservation ger inga ledarrättigheter
  hos arrangören. Databasen stoppar försök att återta en frigjord plats
  genom att svara på en gammal kallelse.
- [Veckovyn](../supabase/migrations/20261215030000_rotation_calendar.sql)
  avgränsar externa träningar och matcher till egna kallade spelare i samma
  klubb. Den visar varken kommentarer eller andra lags fullständiga trupper.

Se [databastesterna](../supabase/tests/activity_places_test.sql),
[MCP-godkännanden](../supabase/tests/activity_place_mcp_test.sql) och
[kalendertesterna](../supabase/tests/rotation_calendar_test.sql).

## Privata kalenderlänkar i Next

En kalenderapp behöver kunna läsa utan webbsession. Inloggad användare kan
skapa eller byta länk med `POST /api/me/calendar/subscription`. Svaret innehåller
`url` med en slumpad 256-bitars token. `DELETE` på samma sökväg återkallar länken.
Båda kräver samma origin. Databasen härleder ägare från `auth.uid()` och sparar
endast den aktuella länkens SHA-256-hash i `private.calendar_subscriptions`.
Ett byte ogiltigförklarar tidigare länk. Utloggning påverkar inte en prenumeration.

`GET /api/me/calendar/subscription` använder den inloggade sessionen och
`has_calendar_subscription()` för att enbart lämna ut om kontot har en länk.
Profilen behåller en ny länk i komponentens minne. Den kan inte hämtas igen.
Vid första skapandet skickar profilen `If-None-Match: *`. Databasen infogar
bara om kontot saknar länk. Konflikt ger HTTP 409 utan att byta ut länken.

Profilen skickar även `X-Forena-Account` vid statuskontroll, skapande, byte
och avstängning. Om värdet skiljer sig från sessionens konto avvisas anropet
med HTTP 401 före databasåtgärden. Headern skyddar mot kontobyten i en annan
flik. Sessionen avgör alltid behörigheten.

`GET /api/me/calendar.ics?token=…` använder enbart länken. Ogiltig eller
återkallad länk ger 404 även med en giltig sessionscookie. Endast serverns
`service_role` kan slå upp hashvärdet via `read_calendar_subscription`.
Hämtning utan token använder sessionens `read_personal_calendar`.
De två avgränsade funktionerna kontrollerar verifierat aktivt konto och
läser i samma ögonblicksbild via `private.personal_calendar_rows`. Eftersom
dessa funktioner körs med ägarens rättigheter prövar de uttryckligen
klubbmedlemskap, egen person eller aktuell vårdnadshavarkoppling, målgrupp,
personlig kallelse, uppdrag, datumgiltigt lagmedlemskap och egen lagåtkomst.
Administrativa roller utökar inte urvalet. Kalenderfilen innehåller inga
personnamn från truppen, e-postadresser, svarskommentarer eller närvarodata.

Sätt `SITE_URL` till webbplatsens HTTPS-adress och konfigurera serverns
`SUPABASE_SECRET_KEY`. Hela URL:en är en läshemlighet. Maskera parametern
`token` i proxyloggar och analysverktyg. Anrop besvaras med `private, no-store`
och `no-referrer`. En återkallelse stoppar kommande hämtningar men kan inte
radera kopior som kalenderappar redan har läst.
