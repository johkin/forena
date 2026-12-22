# Erbjud platser till andra lag

- Status: Redo
- Senast uppdaterad: 2026-12-22
- Berörda dokument: [Aktiviteter](hantera-aktiviteter.md), [kalendern](kalender-vy.md), [rotationsträning](rotationstraning.md), [arbetspass och bemanning](arbetspass-och-bemanning.md), [truppen](hantera-trupp.md), [AI-assistenten](ai-assistent.md), [MCP-servern](../mcp.md) och [arkitekturen](../architecture.md#rotationsträning-inom-klubben).
- Implementation och verifiering: Implementerat i Next, Supabase och MCP. Se [lokal verifiering](#lokal-verifiering) för kontroller och begränsningar.

## Problem och mål

I dagens rotationsträning måste arrangören välja två träningar samma vecka.
Ett lag behöver också kunna erbjuda platser på exempelvis en enskild match
och låta ledarna för inbjudna lag välja deltagare.

I dag har aktivitetstyperna [förval för svarstid](../activity-time-rules.md).
När en ledare skapar en aktivitet med schemalagd kallelse beräknas och
sparas en sista svarstid. Vid ”Skicka nu” eller ”Ingen” kan en ny aktivitet
sakna sparad svarstid. Det påverkar när en obesvarad plats kan frigöras.

## Omfattning

### Ingår

- Erbjudanden på en eller flera valda aktiviteter av alla typer. Träningar
  och matcher är de främsta användningsfallen.
- När funktionen är klar ersätter den dagens veckobaserade rotationsträning
  direkt. Samma flöde används för träningar, matcher och övriga aktiviteter.
- Arrangören väljer för varje erbjudande hur platserna fördelas mellan lagen.
- Ledare i inbjudna lag kan få hjälp av AI att välja spelare ur en undergrupp.
- Ledaren får återkoppling från en AI-modell medan hen skriver lagets
  urvalspolicy. Specen omfattar även MCP-verktyg för funktionen.
- Alla aktiviteter i Förena ska ha en sista svarstid, även när inga andra
  lag bjuds in och när aktiviteten skapas utan kallelse.

### Ingår inte

- Ett obligatoriskt antal pass eller krav på att två pass ligger samma vecka.
- Att fördela specifika arbetsuppgifter mellan lag genom erbjudanden om
  deltagarplatser. Gästspelare och deras familjer får inget arbetsansvar
  genom gästplatsen.
- Parallell drift av det gamla rotationsflödet, överföring av befintliga
  rotationsperioder och särskilda utskick till användare vid införandet.

## Användare, roller och flöden

### Skriva en egen policy

Ledaren väljer aktivitetstyp och ”Egen policy”. När ledaren gör en kort
paus i skrivandet visar Förena modellens tolkning intill textfältet.
Ledaren kan fortsätta skriva och se hur tolkningen ändras innan policyn
sparas. Om ledaren skriver ”Prioritera dem som tränat mest” kan modellen
ge följande återkoppling.

> Flest träningspass och högst närvaroprocent kan ge olika urval.
> Om du menar antal pass kan du skriva ”Prioritera spelare som deltagit
> i flest träningar med vårt lag”.

### Erbjuda och bemanna platser

1. Det arrangerande lagets ledare väljer en eller flera aktiviteter och
   vilka lag som bjuds in.
2. Ledaren anger ett gemensamt antal platser eller ett antal för varje lag.
   Vid flera aktiviteter gäller antalet per tillfälle.
3. Ledarna i de inbjudna lagen väljer deltagare från respektive lag. En ledare
   kan välja en undergrupp, ange tillfälliga instruktioner och be AI:n
   föreslå spelare för alla valda tillfällen samtidigt. AI:n förklarar
   vilka uppgifter och instruktioner som avgjorde varje spelarförslag.
   Ledaren ser eventuella tidskrockar och kan justera eller bekräfta valet.
4. När en ledare bekräftar sitt val reserveras en plats per vald deltagare.
   Spelaren och vårdnadshavarna ser då aktiviteten i kalendern.
5. Valda spelare får sin kallelse vid arrangörens kommande schemalagda
   utskick för aktiviteten. Om utskicket redan har gått eller saknas får
   de kallelsen direkt vid bekräftelsen, förutsatt att svarstiden är giltig.
   När kallelsen skickas kan familjen svara i samma kalenderpost.
6. När en plats frigörs får berörda ledare en avisering. De kan be AI:n
   föreslå en ersättare och själva bekräfta vem som ska kallas.

## Krav

- K-001: Det ska gå att erbjuda platser på en enskild aktivitet oavsett typ.
- K-002: Det arrangerande laget ska kunna välja gemensam pott eller platser
  per lag för varje erbjudande.
- K-003: I en gemensam pott delar alla inbjudna lag på samma antal platser.
- K-004: Med platser per lag ska varje inbjudet lag ha en egen gräns som
  arrangören anger. Antalet får skilja sig mellan lagen.
- K-005: Platsen ska reserveras direkt när det inbjudna lagets ledare
  bekräftar sitt val. Ett obekräftat val tar ingen plats. Reservationen
  kräver varken ett ja från deltagaren eller ett godkännande från arrangören.
- K-006: Det inbjudna lagets ledare ska kunna be om ett förslag på spelare
  ur en vald undergrupp i det egna laget. AI-förslaget får bara innehålla
  spelare ur den gruppen. Ledaren kan ändra eller avstå från förslaget.
  Förslaget i sig får varken reservera platser eller skicka kallelser.
- K-007: AI:n ska som standard eftersträva en rättvis fördelning av platserna
  inom den valda undergruppen. Ledaren ska kunna komplettera urvalet med egna
  instruktioner för den aktuella aktiviteten. Instruktionerna är frivilliga.
- K-008: Vid rättvis fördelning ska AI:n först prioritera den som deltagit
  färre gånger. Vid lika många deltaganden ska den som fått färre
  erbjudanden prioriteras. Först när både deltagande och antal erbjudanden
  är lika ska den som lämnat färre återbud prioriteras.
- K-009: För varje spelare ska jämförelsen i K-008 omfatta samma
  aktivitetstyp hos alla andra lag i föreningen. Det egna lagets aktiviteter,
  andra aktivitetstyper och aktiviteter i andra föreningar ska uteslutas
  från den jämförelsen.
- K-010: Det inbjudna lagets ledare ska kunna beskriva lagets urvalspolicy
  i fritext. När spelare uppfyller de tillfälliga instruktionerna lika väl
  eller instruktioner saknas ska lagets policy styra. Vid lika prioritet
  enligt policyn eller om policy saknas gäller rättvis fördelning enligt
  K-008 och K-009.
- K-011: Ledaren ska välja en huvudprincip för lagets policy med tre
  radioknappar. ”Rättvis fördelning” är förvald när laget saknar policy
  för den aktuella aktivitetstypen.
  ”Prioritera träningsnärvaro” prioriterar högst registrerad närvaro på
  det egna lagets träningar. ”Egen policy” visar en textruta där ledaren
  kan beskriva hur spelare ska väljas.
- K-012: Oavsett vald huvudprincip ska ledaren kunna ge frivilliga
  instruktioner för en enskild uttagning. De ska bara gälla den uttagningen
  och får inte ändra lagets sparade policy.
- K-013: Det inbjudna laget ska kunna spara en urvalspolicy per aktivitetstyp.
  Alla lagets ledare delar policyn. AI:n ska automatiskt använda den vid
  kommande uttagningar för samma aktivitetstyp. Om laget saknar policy för
  en aktivitetstyp gäller rättvis fördelning för den typen.
- K-014: Inom den valda undergruppen ska AI:n först följa ledarens
  tillfälliga instruktioner, därefter lagets policy för aktivitetstypen
  och sist tillämpa rättvis fördelning. En tillfällig instruktion får
  alltså ändra vem som föreslås även när policyn skulle prioritera någon annan.
- K-015: När ledaren angett tillfälliga instruktioner ska AI:n tillsammans
  med förslaget förklara hur de påverkade urvalet.
- K-016: AI:n får aldrig gissa en spelares position. Om den valda
  undergruppen saknar spelare med en efterfrågad position registrerad
  ska AI:n föreslå spelare för de övriga positioner den kan bemanna.
  För varje obesatt plats ska AI:n visa vilken position som saknas och
  varför platsen lämnats öppen. Ledaren ska kunna komplettera urvalet
  manuellt eller ändra instruktionerna och be om ett nytt förslag.
- K-017: När en spelare tackar nej eller lämnar återbud ska den reserverade
  platsen omedelbart återgå till den gemensamma potten om lagen delar
  platserna. Alla inbjudna lag ska då kunna ta platsen på samma villkor.
  Laget som fick återbudet har ingen förtur.
- K-018: Vid platser per lag ska ett nej eller återbud frigöra platsen
  inom det berörda lagets kvot. Övriga lags kvoter ska förbli oförändrade.
  Oavsett fördelningssätt ska en ledare bekräfta en eventuell ersättare
  enligt K-005 innan platsen reserveras på nytt.
- K-019: En obesvarad kallelse ska hålla platsen reserverad fram till
  sista svarstid. Om kallelsen då fortfarande är obesvarad ska platsen
  automatiskt frigöras enligt K-017 och K-018. Ett ja som registrerats
  i tid ska behålla sin reservation.
- K-020: När en plats frigörs på grund av uteblivet svar ska berörda
  ledare få en avisering om den lediga platsen. Kallelsen ska behålla
  statusen ”Ej svarat” i historiken. Uteblivet svar får inte räknas
  som ett aktivt återbud i framtida urval.
- K-021: När ordinarie svarstid har gått ut ska det inbjudna lagets ledare
  kunna kalla en ersättare med en egen sista svarstid. Den ska ligga i
  framtiden och får som längst sträcka sig till aktivitetens start.
  Svarstiden gäller bara ersättarens kallelse. Aktivitetens ordinarie
  svarstid ska vara oförändrad och redan stängda kallelser förbli stängda.
- K-022: Om ersättaren inte svarar före sin egen sista svarstid ska
  platsen frigöras, berörda ledare aviseras och ”Ej svarat” bevaras
  enligt K-019 och K-020.
- K-023: När en aktivitet skapas ska Förena automatiskt beräkna och spara
  sista svarstid utifrån aktivitetstypens befintliga förval för laget.
  Det gäller alla aktivitetstyper och varje tillfälle i en serie. Ledaren
  ska kunna ändra tiden. Regeln gäller för ”Ingen”, ”Skicka nu” och
  ”Schemalägg”. Att spara en svarstid ska i sig aldrig skicka en kallelse.
- K-024: Kallelser till spelare i inbjudna lag ska följa aktivitetens
  ordinarie sista svarstid. En individuell svarstid enligt K-021 gäller
  bara den aktuella ersättaren.
- K-025: Om den förvalda sista svarstiden redan har passerat för en
  kommande aktivitet ska Förena föreslå aktivitetsstart som ny sista
  svarstid. Ledaren måste aktivt bekräfta den nya tiden eller välja en
  annan framtida tid senast vid aktivitetsstart innan utskick tillåts.
  Ett förslag i sig får aldrig ändra svarstiden eller utlösa ett utskick.
- K-026: En kallelse får bara skickas om dess sista svarstid infaller
  strikt efter utskicket och senast vid aktivitetens start. Om tiden saknas
  eller har gått ut ska utskicket stoppas tills ledaren har angett en
  giltig tid. Detta gäller även direktutskick, schemalagda utskick,
  försenade utskick och nya försök. För en ersättare gäller den individuella
  svarstiden enligt K-021.
- K-027: När den nya funktionen är klar ska den ersätta den veckobaserade
  implementationen direkt. Alla erbjudanden om rotationsträning ska då
  hanteras via aktiviteter. Ledaren ska varken behöva skapa en rotationsperiod
  eller välja mellan två flöden. Det behövs ingen särskild hantering av
  äldre kallelser vid införandet. K-023–K-026 gäller fortsatt.
- K-028: Om arrangören har ett kommande schemalagt kallelseutskick för
  aktiviteten ska de valda spelarna kallas samtidigt som arrangörens
  spelare. Deras platser ska vara reserverade från ledarens bekräftelse
  enligt K-005 även under väntetiden.
- K-029: Om arrangören redan har skickat kallelserna eller saknar ett
  schemalagt utskick ska de valda spelarna kallas direkt när det inbjudna
  lagets ledare bekräftar valet. Kravet på en giltig svarstid i K-026
  gäller både vid direktutskick och schemalagda utskick.
- K-030: Direkt när ledaren bekräftar urvalet ska aktiviteten visas i
  spelarens och vårdnadshavarnas kalender. I väntan på en schemalagd
  kallelse ska posten visa ”Plats reserverad”, arrangerande lag, datum,
  tid, plats och planerad tid för utskicket.
- K-031: Det ska gå att svara först när kallelsen skickats. Då ska samma
  kalenderpost uppdateras och visa svarsalternativen. Aktiviteten får
  inte visas dubbelt.
- K-032: Före bekräftelse ska Förena varna det inbjudna lagets ledare
  om en vald eller föreslagen spelare redan har tackat ja till eller har
  en reserverad plats på en annan aktivitet som överlappar i tid.
  Varningen ska visas både vid manuellt urval och vid AI-förslag.
  Ledaren ska kunna behålla spelaren och bekräfta valet trots tidskrocken.
- K-033: Vid rättvis fördelning ska AI:n som standard jämföra deltagande,
  erbjudanden och återbud under de senaste sex månaderna räknat från
  uttagningstillfället. Lagets ledare ska kunna ändra jämförelseperioden
  i den gemensamma policyn för respektive aktivitetstyp.
- K-034: AI-förslaget ska visa ledaren start- och slutdatum för den
  jämförelseperiod som faktiskt har använts.
- K-035: AI:n ska markera saknad närvaroregistrering som okänd och visa
  ledaren vilka spelares underlag som är ofullständigt. Ett ja-svar får
  inte ersätta en närvaroregistrering. Om de saknade uppgifterna kan ändra
  vem som får en plats ska AI:n visa alternativen och låta ledaren avgöra.
  AI:n ska fortfarande föreslå spelare för de platser som inte påverkas.
- K-036: Om olika rimliga tolkningar av policyn eller en tillfällig
  instruktion leder till olika spelarurval ska AI:n be ledaren förtydliga
  texten innan den avgör de berörda platserna. Ger tolkningarna samma
  urval ska AI:n visa förslaget direkt och förklara sin tolkning.
- K-037: En AI-modell ska automatiskt ge återkoppling i anslutning till
  textfältet medan ledaren formulerar eller ändrar sin policy. Ledaren ska
  kunna se hur modellen tolkar texten och vad som är otydligt utan att
  först spara policyn eller begära ett spelarurval.
- K-038: Återkopplingen ska avse den senaste texten. Den får inte skriva
  över ledarens formulering, ändra den sparade policyn, reservera platser
  eller skicka kallelser. Om återkopplingen uteblir ska ledaren se det
  och kunna fortsätta redigera med texten kvar.
- K-039: Behöriga ledare ska kunna använda funktionen via Förenas MCP-server.
  Det ska bland annat gå att skicka ett policyutkast för AI-återkoppling
  och få samma typ av tolkning och förtydliganden som i Förena. Granskning
  av ett utkast ska vara fristående från att spara lagets policy.
- K-040: Via MCP ska ledaren kunna läsa lagets policy, se inkommande
  erbjudanden och lediga platser samt få motiverade förslag på spelare
  och ersättare från vald undergrupp. Samma urvalsregler och varningar
  gäller som i Förena.
- K-041: Ledaren ska via MCP kunna förbereda en policyändring, erbjuda
  andra lag platser och förbereda uttagningar med tillhörande kallelser.
  Varje ändring kräver uttryckligt godkännande i Förena. Varken ett
  MCP-förslag eller en öppnad granskningslänk får ändra lagets policy,
  publicera ett erbjudande, reservera platser eller utlösa utskick.
- K-042: Vid godkännande ska Förena kontrollera behörighet och aktuellt
  underlag igen. För en uttagning omfattar det vald undergrupp, spelare,
  lediga platser och svarstid. Om urvalet inte längre kan genomföras ska
  ledaren få veta varför. Upprepat godkännande av samma förslag får inte
  skapa dubbla reservationer eller kallelser.
- K-043: Arrangören ska kunna markera flera aktiviteter och i ett steg
  erbjuda de inbjudna lagen platser på samtliga valda tillfällen.
  Varje aktivitet ska ha egna platser även vid gemensam pott mellan lag.
- K-044: Det inbjudna lagets ledare ska kunna välja olika spelare vid
  varje tillfälle. Reservationer, kallelser, svar och återbud ska hanteras
  separat för varje aktivitet.
- K-045: Ledaren ska kunna be AI:n om ett samlat förslag för flera
  aktiviteter. Vid rättvis fördelning ska AI:n ta hänsyn till både
  historiken och hur platserna i förslaget fördelas över tillfällena.
  Ledaren ska kunna granska och justera urvalet per aktivitet. Föreslagna
  platser räknas varken som reservationer eller som faktiskt deltagande.
- K-046: Erbjudanden mellan lag gäller deltagarplatser även på aktiviteter
  av typen Arbetspass. Specifika uppgifter som kiosk och sekretariat ska
  hanteras separat i aktivitetens bemanningsschema.
- K-047: En gästplats får inte medföra krav på att spelaren eller familjen
  tar ett arbetspass. Varken reservation, kallelse, ja-svar eller deltagande
  får lägga till dem i arrangörens automatiska tilldelning av arbetsuppgifter.
- K-048: När ett nej eller återbud frigör en plats ska berörda ledare
  aviseras. Ledare i lag som kan ta platsen enligt K-017 och K-018 ska
  kunna be AI:n föreslå en ersättare. Samma regler för urval och
  bekräftelse gäller som vid den ursprungliga uttagningen.
- K-049: För varje föreslagen spelare ska AI:n visa ledaren hur den
  tillämpat policyn och vilka uppgifter som avgjorde valet. Motiveringen
  ska ange de relevanta värdena för spelaren och den använda perioden.
- K-050: Om en kallelse aldrig skickas för att sista svarstiden har gått
  ut ska Förena frigöra den reserverade platsen enligt K-017 och K-018
  och visa ledaren varför utskicket stoppades. Händelsen får inte påverka
  spelarens urvalshistorik. Den räknas varken som ett erbjudande, ett
  uteblivet svar eller ett återbud.
- K-051: Arrangören ska kunna ta bort ett enskilt erbjudande efter
  bekräftelse. Visa berörda gäster och förklara att alla aktiva platser
  avbokas, även vid ja-svar. Avisera gästerna och deras vårdnadshavare.
  Själva aktiviteten och lagets ordinarie kallelser ska finnas kvar.

## Data, integrationer och kvalitetskrav

Erbjudandet behöver ange aktivitet, inbjudna lag, fördelningssätt och antal
platser. Vid bekräftelse ska systemet kontrollera och reservera lediga
platser i samma steg så att samtidiga val inte kan överskrida kapaciteten.
Urvalet behöver skilja på personliga erbjudanden, reservationer,
kallelsesvar, återbud och faktisk närvaro. Ett ja-svar räcker inte
för att räkna ett tillfälle som genomfört. Saknad närvaroregistrering
innebär okänd närvaro enligt [närvaroregistreringens K-002](narvaroregistrering.md).

Håll deltagarplatser och platser i [bemanningsschemat](../activity-duty-schedule.md)
åtskilda. En separat frivillig bokning följer befintliga regler för
[arbetspass och bemanning](arbetspass-och-bemanning.md).

Kontrollera svarstiden både när utskicket planeras och på servern när
kallelsen faktiskt ska skickas. En kallelse som var giltig vid köläggning
kan ha blivit ogiltig medan den väntade.

### AI-återkoppling och MCP

Skilj granskningen av en text från en uttagning. Modellen kan förklara
en möjlig tvetydighet medan ledaren skriver utan att få lagets spelarlista
eller enskilda spelares närvaro. Först vid en uttagning kan Förena bedöma
om tolkningarna faktiskt ger olika spelare enligt K-036.

Använd [Förenas befintliga MCP-katalog](../mcp.md) på `/api/mcp`.
Operationerna ska kunna hittas med `search_tools`. Lagbundna anrop kräver
ett uttryckligt `teamId`, giltigt samtycke, aktuell behörighet i laget och
databasens åtkomstkontroller. Kontrollera detta vid varje anrop. Åtkomst
till ett erbjudande ger inte tillgång till det andra lagets trupp eller
interna policy. Respektera separata samtycken för närvaro och kallelsesvar.

| Uppgift | Anropsväg | Vad ledaren får |
| --- | --- | --- |
| Läsa lagets policy | `call_tool` | Sparad policy och jämförelseperiod för vald aktivitetstyp |
| Granska ett utkast | `call_tool` | Tolkning, oklarheter och förslag på tydligare text |
| Läsa erbjudanden | `call_tool` | Aktivitet, berörda lag, lediga platser och svarstid |
| Föreslå spelare eller ersättare | `call_tool` | Urval ur vald undergrupp, motivering, jämförelseperiod, osäkerheter och tidskrockar |
| Ändra policy eller erbjuda platser | `stage_tool` | Förhandsgranskning av ändringen och länk för godkännande i Förena |
| Ta bort ett erbjudande | `stage_tool` | Förhandsgranskning med berörda lag och gäster samt länk för att godkänna avbokningen i Förena |
| Förbereda uttagning eller ersättare | `stage_tool` | Förhandsgranskning med spelare, platser, tid för utskick och sista svarstid |

När ledaren godkänner ett urval i Förena räknas det som bekräftelsen
enligt K-005. Kallelserna följer samma tidsregler som i K-026 och K-028–K-029.

## Acceptanskriterier

- AK-001 (K-001): Om F2015 bara har ett pass under veckan kan ledaren ändå
  erbjuda platser på det. Samma möjlighet finns för en match och ett möte.
- AK-002 (K-002, K-003): Med fyra gemensamma platser återstår en plats för
  antingen F2016 eller F2017 när F2016 har tagit tre. Om lagen samtidigt
  försöker ta den sista platsen kan bara ett av dem få den.
- AK-003 (K-002, K-004): Med tre platser för F2016 och en för F2017 kan
  F2016 inte ta en fjärde plats även om F2017 har sin plats kvar.
- AK-004 (K-003, K-005): När F2016:s ledare markerar två deltagare i en
  gemensam pott på fyra ser F2017 fortfarande fyra lediga platser. När ledaren
  bekräftar valet återstår två platser även om ingen deltagare har svarat.
- AK-005 (K-004, K-005): Om F2016 har tre platser och F2017 har en ska en
  bekräftad tilldelning i F2016 lämna två lediga i F2016 och en i F2017.
- AK-006 (K-005, K-006): När en ledare ber om två spelare ur en undergrupp
  med sex spelare ska alla föreslagna spelare tillhöra gruppen. Om ledaren
  byter ut en spelare före bekräftelse reserveras platserna först vid
  bekräftelsen och bara för de två spelarna i det slutliga valet.
- AK-007 (K-006): Om gruppen har färre spelare än antalet efterfrågade
  platser får AI:n inte fylla ut förslaget med andra spelare i laget.
- AK-008 (K-007, K-010): När laget saknar policy och ledaren lämnar
  instruktionerna tomma ska AI:n föreslå en rättvis fördelning utan att
  ledaren behöver välja metod.
- AK-009 (K-006, K-007): Laget saknar policy och två spelare i undergruppen
  har samma prioritet enligt fördelningsregeln. Om ledaren skriver
  ”Prioritera den som inte spelade match i helgen” ska AI:n föreslå den
  av de två som enligt tillgängliga uppgifter inte spelade då.
- AK-010 (K-008): Elsa och Tilda har fått tre erbjudanden var och lämnat
  lika många återbud. Närvaron är registrerad för alla tre tillfällena.
  Elsa har deltagit en gång och Tilda två. Om en plats finns och övriga
  förutsättningar är lika ska AI:n föreslå Elsa.
- AK-011 (K-009): När F2016 ska bemanna en match hos F2015 räknas spelarens
  matcherbjudanden, återbud och faktiska matchdeltagande hos både F2015 och
  F2014 i samma förening. Träningar hos F2015, matcher med det egna laget
  F2016 och matcher i en annan förening påverkar inte jämförelsen.
- AK-012 (K-010, K-011): Det finns en plats. Ledaren har valt ”Prioritera
  träningsnärvaro”. Elsa har deltagit i åtta av tio egna träningar och
  Tilda i nio av tio. AI:n ska föreslå Tilda även om hon rotationstränat
  två gånger och Elsa bara en. Ledaren har inte gett extra instruktioner.
- AK-013 (K-008, K-009, K-010): Om båda i AK-012 har deltagit i nio av tio
  egna träningar och har lika många erbjudanden och återbud ska AI:n
  föreslå Elsa eftersom hon rotationstränat färre gånger.
- AK-014 (K-011): När laget saknar policy är bara ”Rättvis fördelning”
  markerad. När ledaren väljer ”Egen policy” avmarkeras det tidigare valet
  och ledaren kan skriva och spara sin egen text. De två färdiga valen
  kräver ingen fritext.
- AK-015 (K-007, K-012): Ledaren skriver ”Prioritera en målvakt den här
  gången” vid en uttagning. Vid nästa uttagning är fältet för tillfälliga
  instruktioner tomt och AI:n använder lagets oförändrade policy utan
  önskemålet om en målvakt.
- AK-016 (K-011, K-013): En ledare i F2016 sparar ”Prioritera träningsnärvaro”
  för matcher. När en annan ledare i F2016 ber om ett matchförslag används
  den policyn automatiskt. Vid en rotationsträning används rättvis fördelning
  eftersom laget ännu saknar en policy för träningar.
- AK-017 (K-010, K-013): Den andra ledaren sparar en egen policy för
  träningar. När den första ledaren ber om förslag används den sparade
  texten för träningar och fortfarande ”Prioritera träningsnärvaro” för matcher.
- AK-018 (K-006, K-014, K-015): Ledaren skriver ”Vi behöver en målvakt”
  för en matchplats. I undergruppen finns en utespelare med 100 procents
  träningsnärvaro och två målvakter med 90 respektive 80 procent. Lagets
  policy prioriterar träningsnärvaro. AI:n ska föreslå målvakten med
  90 procent och förklara att instruktionen avgjorde positionen och att
  träningsnärvaron avgjorde valet mellan målvakterna.
- AK-019 (K-008, K-009, K-014): Om båda målvakterna i AK-018 har samma
  träningsnärvaro, lika många erbjudanden och lika många återbud ska AI:n
  föreslå den som spelat färre matcher med andra lag i föreningen.
- AK-020 (K-006, K-016): Ledaren söker två backar och en målvakt. I den
  valda undergruppen är Elsa och Tilda registrerade som backar. Övriga
  spelare saknar registrerad position. AI:n föreslår Elsa och Tilda och
  visar ”Ingen registrerad målvakt hittades i undergruppen”. Målvaktsplatsen
  står öppen även om det finns en registrerad målvakt utanför gruppen.
- AK-021 (K-005, K-016): Efter förslaget i AK-020 kan ledaren själv välja
  en tredje spelare eller ändra instruktionerna och be om ett nytt förslag.
  Inga platser reserveras förrän ledaren bekräftar sitt val.
- AK-022 (K-003, K-005, K-017): Alla fyra gemensamma platser är reserverade.
  När en spelare i F2016 lämnar återbud ska både F2016 och F2017 direkt
  se en ledig plats. F2017 kan ta den utan att vänta på F2016. Om båda
  lagen bekräftar samtidigt kan bara ett av dem få platsen.
- AK-023 (K-004, K-018): F2016 och F2017 har fyllt sina respektive kvoter.
  När en spelare i F2016 tackar nej får F2016 en ledig plats och F2017
  har fortfarande noll. Ingen ersättare kallas automatiskt.
- AK-024 (K-017, K-019, K-020): F2016 och F2017 delar två platser. En
  spelare har tackat ja och en har inte svarat. Strax före sista svarstid
  kl. 12.00 är båda platserna reserverade. Kl. 12.00 blir exakt en plats
  ledig för båda lagen utan att en ledare behöver göra något. Berörda ledare
  aviseras och spelaren som tackat ja behåller sin plats.
- AK-025 (K-018, K-019, K-020): Vid separata kvoter frigör ett uteblivet
  svar i F2016 bara en plats i F2016. Kallelsen står kvar som ”Ej svarat”
  även efter att en ersättare valts. Spelarens antal återbud är oförändrat.
- AK-026 (K-005, K-021): En match börjar kl. 18.00. Ordinarie svarstid
  gick ut kl. 12.00. Kl. 12.15 bekräftar ledaren en ersättare med sista
  svarstid kl. 15.00. Platsen reserveras direkt. Kl. 14.00 kan ersättaren
  svara medan den ursprungliga kallelsen fortfarande är stängd.
- AK-027 (K-021): I AK-026 ska kl. 18.00 godtas som sista svarstid.
  Kl. 18.01 och tider som redan passerat när ersättaren kallas ska avvisas.
- AK-028 (K-019, K-020, K-022): Om ersättaren i AK-026 inte svarar hålls
  platsen reserverad fram till kl. 15.00. Då frigörs den automatiskt,
  ledarna aviseras och ersättarens kallelse står kvar som ”Ej svarat”.
- AK-029 (K-023): Lagets förval för träning är två timmar före start.
  En träning kl. 18.00 som skapas dagen innan får sista svarstid kl. 16.00
  oavsett om ledaren väljer ”Ingen”, ”Skicka nu” eller ”Schemalägg”.
  Med ”Ingen” skapas inga kallelser. Regeln gäller även utan gästlag.
- AK-030 (K-023, K-024): Ledaren ändrar den föreslagna svarstiden från
  kl. 16.00 till kl. 15.00. När aktiviteten öppnas igen står kl. 15.00
  kvar. Samma tid gäller för ordinarie kallelser i det egna laget och i
  alla inbjudna lag, även om lagens förval skiljer sig åt.
- AK-031 (K-023): För en serie med träning kl. 18.00 två tisdagar i rad
  och förvalet två timmar före start sparas kl. 16.00 respektive tisdag.
- AK-032 (K-025, K-026): Kl. 16.00 skapar en ledare en träning kl. 18.00.
  Förvalet ger kl. 12.00 samma dag. Förena föreslår kl. 18.00 och blockerar
  ”Skicka nu” tills ledaren bekräftar kl. 18.00 eller väljer en giltig tid,
  exempelvis kl. 17.30. Kl. 16.00 och kl. 18.01 godtas inte.
- AK-033 (K-026): En kallelse har planerat utskick kl. 11.00 och sista
  svarstid kl. 12.00. Om utskicket försenas till kl. 12.00 eller senare
  ska det stoppas. Ett nytt försök med samma svarstid får inte skicka
  kallelsen eller automatiskt förlänga svarstiden.
- AK-034 (K-021, K-024, K-026): I AK-026 får ersättarens kallelse skickas
  kl. 12.15 med svarstid kl. 15.00. Ett ordinarie utskick med den passerade
  svarstiden kl. 12.00 är samtidigt spärrat.
- AK-035 (K-001, K-027): Efter bytet kan ledaren öppna en träning och
  erbjuda platser i samma flöde som för en match. Det finns inget separat
  val för att starta en veckobaserad rotationsperiod. Ledaren kan fullfölja
  erbjudandet även om laget bara har en träning.
- AK-036 (K-027): Den nya funktionen kan tas i bruk utan att gamla
  rotationsperioder behöver slutföras eller föras över. Själva införandet
  skickar inga kallelser eller aviseringar om ändrad svarstid.
- AK-037 (K-005, K-028): På måndagen bekräftar F2016:s ledare Elsa för
  en match hos F2015. F2015 har schemalagt utskicket till onsdag kl. 18.00
  med sista svarstid på fredag. Elsas plats är reserverad från måndagen.
  Hon får sin kallelse på onsdagen tillsammans med F2015:s spelare.
- AK-038 (K-026, K-029): När F2016:s ledare bekräftar Tilda på torsdagen
  för samma match får Tilda sin kallelse direkt. Elsa och F2015:s spelare
  får inga nya kallelser.
- AK-039 (K-026, K-029): Om F2015 saknar schemalagt utskick och sista
  svarstid ligger i framtiden får Elsa sin kallelse direkt vid bekräftelsen.
  Har svarstiden gått ut stoppas utskicket tills en giltig tid finns.
- AK-040 (K-005, K-030, K-031): I AK-037 ser Elsa och hennes vårdnadshavare
  matchen hos F2015 direkt efter ledarens bekräftelse på måndagen. De ser
  matchens datum, tid och plats samt ”Plats reserverad” och ”Kallelse skickas
  onsdag kl. 18.00”. Det går ännu inte att svara.
- AK-041 (K-028, K-031): När kallelsen i AK-037 skickas på onsdagen kan
  Elsa och hennes vårdnadshavare svara i samma kalenderpost. Matchen visas
  fortfarande bara en gång i respektive kalender.
- AK-042 (K-005, K-032): Elsa har tackat ja till träning med F2016
  kl. 17.30–19.00. När ledaren manuellt väljer henne till rotationsträning
  med F2015 samma dag kl. 18.00–19.30 visas en varning före bekräftelsen.
  Ledaren kan ändå bekräfta Elsa och reservera platsen.
- AK-043 (K-006, K-030, K-032): Tilda har en reserverad matchplats
  kl. 14.00–15.30. Kallelsen har ännu inte skickats. Om AI:n föreslår
  henne för en annan match samma dag kl. 15.00–16.30 visas tidskrocken
  med förslaget. Ledaren kan byta spelare eller bekräfta Tilda.
- AK-044 (K-009, K-033, K-034): En ledare ber om ett matchförslag den
  15 oktober 2026 utan att ha ändrat jämförelseperioden. Förslaget visar
  15 april–15 oktober 2026. Matchhistorik med andra lag i föreningen från
  maj räknas med. Deltagande, erbjudanden och återbud från mars räknas bort.
- AK-045 (K-013, K-033, K-034): Laget ändrar perioden för träningar till
  tre månader. När en annan ledare ber om ett träningsförslag den 15 oktober
  2026 visas och används 15 juli–15 oktober 2026. För matcher används
  fortfarande sex månader.
- AK-046 (K-008): Elsa har fått två erbjudanden och lämnat återbud båda
  gångerna. Tilda har fått två erbjudanden, deltagit en gång och aldrig
  lämnat återbud. Vid rättvis fördelning går Elsa före Tilda eftersom
  hon deltagit färre gånger.
- AK-047 (K-008): Tilda och Alma har deltagit en gång var. Tilda har fått
  två erbjudanden och lämnat ett återbud. Alma har fått tre erbjudanden
  och aldrig lämnat återbud. Tilda går före eftersom hon fått färre
  erbjudanden.
- AK-048 (K-008, K-020): Alma och Saga har deltagit en gång var och fått
  två erbjudanden var. Den andra gången lämnade Alma återbud medan Saga
  inte svarade. Båda var registrerade som frånvarande. Saga går före
  eftersom hon har färre återbud.
- AK-049 (K-008, K-035): Två platser ska fördelas rättvist mellan tre
  spelare. Alma har aldrig erbjudits en plats. Tilda har deltagit två
  gånger. Elsa har tackat ja tre gånger men bara ett deltagande är
  registrerat. De andra två tillfällena saknar närvaroregistrering.
  AI:n föreslår Alma för den första platsen, visar att Elsas närvaro
  är okänd vid två tillfällen och låter ledaren välja mellan Elsa och
  Tilda för den andra platsen.
- AK-050 (K-008, K-035): Om Tilda i AK-049 i stället har deltagit fyra
  gånger föreslår AI:n Alma och Elsa. Elsas två okända tillfällen visas
  fortfarande men kan inte ändra vilka två spelare som får plats.
- AK-051 (K-036): Elsa har deltagit i åtta av tio träningar och Tilda i
  sex av sex. För en plats med instruktionen ”Prioritera den som tränat
  mest” ska AI:n fråga om ledaren menar flest pass eller högst andel.
  Om Tilda i stället har deltagit i sex av tio ska AI:n föreslå Elsa direkt
  och förklara att hon har både flest pass och högst närvaroprocent.
- AK-052 (K-037, K-038): Ledaren skriver ”Prioritera dem som tränat mest”
  under ”Egen policy”. Utan att ledaren trycker på en knapp uppmärksammar
  modellen skillnaden mellan antal pass och närvaroprocent. Lagets sparade
  policy är oförändrad.
- AK-053 (K-038): Ledaren ändrar texten till ”Prioritera högst andel
  genomförda träningar”. Om svaret för den gamla texten anländer sist
  visas ändå bara återkopplingen för den nya texten. Om ledaren tömmer
  fältet försvinner återkopplingen.
- AK-054 (K-038): Om modellen inte svarar ser ledaren att återkopplingen
  är otillgänglig och kan fortsätta skriva utan att förlora sin text.
- AK-055 (K-039): En behörig ledare hittar policygranskningen via
  `search_tools` och kan granska samma utkast som i AK-052 via MCP.
  Svaret beskriver båda tolkningarna. Ingen policy, reservation eller
  kallelse skapas eller ändras.
- AK-056 (K-039): Om ledaren förlorar åtkomst till laget efter sökningen
  nekas nästa anrop även om klienten har sparat verktygsbeskrivningen.
- AK-057 (K-040, K-041): F2016:s ledare läser lagets matchpolicy via MCP
  och förbereder en ändring. Den tidigare policyn gäller tills ledaren
  godkänner ändringen i Förena. Därefter visar en ny läsning den nya policyn.
- AK-058 (K-040, K-041): F2015:s ledare förbereder ett erbjudande med två
  platser via MCP. Först efter godkännande i Förena kan F2016:s ledare
  se erbjudandet, antalet lediga platser och sista svarstid via MCP.
  Ledaren kan begära ett motiverat urval eller en ersättare ur en undergrupp
  utan att antalet lediga platser ändras.
- AK-059 (K-005, K-041, K-042): F2016:s ledare förhandsgranskar en uttagning
  till den sista gemensamma platsen. F2017 hinner ta platsen. När F2016:s
  ledare försöker godkänna förslaget i Förena visas att platsen är upptagen.
  Ingen ny reservation eller kallelse skapas.
- AK-060 (K-029, K-041, K-042): Vid ett giltigt direktutskick för en
  ersättare skapar ledarens godkännande i Förena en reservation och en
  kallelse. Om ledaren godkänner samma förslag igen visas samma kvitto.
  Fortfarande finns bara en reservation och en kallelse.
- AK-061 (K-043, K-044): F2015 markerar åtta träningar och erbjuder
  F2016 två platser per träning i ett steg. F2016 ser åtta tillfällen
  med två platser vardera. När den första träningen är full har de
  sju övriga fortfarande två lediga platser var.
- AK-062 (K-006, K-045): F2016 ber om en rättvis fördelning av de sexton
  platserna i AK-061. Undergruppen består av åtta tillgängliga spelare med
  likvärdig historik och inga andra urvalskriterier. AI:n föreslår två
  olika spelare per träning och två träningar per spelare. Ledaren kan
  justera ett tillfälle utan att förslaget reserverar några platser.
- AK-063 (K-018, K-044): Elsa har tackat ja till träning två och fem.
  När hon lämnar återbud till träning två frigörs en plats där. Hennes
  plats, kallelse och ja-svar till träning fem ligger kvar.
- AK-064 (K-046, K-047): Elsa är gästspelare från F2016 vid F2015:s match.
  Hon kan tacka ja utan att familjen bokar ett arbetspass. När F2015
  genererar ett schema för kiosk och sekretariat undantas Elsa och hennes
  familj från tilldelningen även efter hennes ja-svar.
- AK-065 (K-001, K-046): På en aktivitet av typen Arbetspass finns två
  lediga deltagarplatser för F2016 och en ledig kioskplats. När F2016
  reserverar en deltagarplats återstår en deltagarplats. Kioskplatsen
  är fortfarande ledig.
- AK-066 (K-006, K-017, K-048): När spelaren i AK-022 lämnar återbud
  aviseras ledarna i F2016 och F2017 om den lediga platsen. Båda lagen
  kan be om förslag från sin egen undergrupp. Platsen förblir ledig tills
  en ledare bekräftar sitt val.
- AK-067 (K-018, K-048): Vid ett nej i AK-023 får F2016:s ledare en
  avisering och kan be om en ersättare. F2017 kan inte bemanna den platsen.
- AK-068 (K-008, K-034, K-049): I AK-047 ska motiveringen ange att Tilda
  och Alma har deltagit en gång var och att Tilda fått två erbjudanden
  mot Almas tre. Ledaren ser vilken period som jämförts och att det var
  antalet erbjudanden som avgjorde.
- AK-069 (K-020, K-026, K-050): En spelare har en reserverad plats när
  det försenade utskicket i AK-033 stoppas. Platsen frigörs och ledaren
  ser att kallelsen aldrig skickades eftersom svarstiden gått ut.
  Spelarens antal erbjudanden, uteblivna svar och återbud är oförändrade.
  En kallelse som skickades i tid men förblev obesvarad hanteras enligt
  K-019 och K-020.
- AK-070 (K-051): Arrangören kan avbryta utan ändring eller bekräfta att
  ett tomt erbjudande tas bort. Aktiviteten går att erbjuda på nytt.
  Gamla bekräftelser påverkar inte det nya erbjudandet.
- AK-071 (K-051): Vid bekräftelse avbokas både gäster som tackat ja och
  gäster som väntar på kallelse eller svar. Endast berörda spelare och
  vårdnadshavare aviseras. Ett syskons ordinarie kallelse finns kvar.
  Ingen ersättare efterfrågas.
- AK-072 (K-051): En ändrad gästlista kräver ny granskning. Ett inbjudet
  lag kan inte ta bort erbjudandet. Samma regler gäller via MCP.

## Bekräftade beslut och motiv

- Q1. Arrangören väljer fördelningssätt per erbjudande (alternativ C).
  Det gör det möjligt att dela en pott eller reservera platser för olika lag.
- Q2. Det inbjudna lagets ledare reserverar platsen vid bekräftelse
  (alternativ A). Vid uteblivet svar gäller reservationen till sista svarstid.
- Q3. Rättvis fördelning är standard för AI-förslag ur en undergrupp.
  Ledaren kan komplettera med egna instruktioner (alternativ C).
- Q4. Faktiskt deltagande väger tyngst. Även tidigare erbjudanden och
  återbud ska påverka bedömningen (alternativ C).
- Q5. Jämför samma aktivitetstyp hos alla andra lag i föreningen
  (alternativ B). Matchmöjligheter och rotationsträningar följs upp var för sig.
- Q6. Lagets uttryckliga policy går före rättvis fördelning. Rättvis fördelning
  avgör vid lika prioritet och är standard när laget saknar policy.
- Q7a. Ledaren väljer en av två färdiga principer eller skriver en egen
  policy. Tillfälliga instruktioner gäller bara den aktuella uttagningen.
- Q7b. Lagets ledare delar en policy per aktivitetstyp. AI:n återanvänder
  den automatiskt. Rättvis fördelning gäller tills laget väljer något annat
  för den typen.
- Q8. Tillfälliga instruktioner går före lagets policy. Rättvis fördelning
  avgör därefter vid lika prioritet. AI:n ska förklara hur instruktionerna
  påverkade förslaget.
- Q9. AI:n ska ge ett delvis färdigt förslag när uppgifter om positioner
  saknas. Ledaren kan fylla de öppna platserna eller ändra instruktionerna.
  AI:n får aldrig gissa positioner.
- Q10. Vid nej eller återbud återgår en delad plats direkt till den
  gemensamma potten utan förtur. Vid platser per lag gäller lagets egen kvot.
- Q11. Vid sista svarstid frigörs obesvarade platser automatiskt med samma
  fördelning som vid återbud. Ledarna aviseras och historiken skiljer
  uteblivna svar från återbud.
- Q12. Efter ordinarie svarstid kan ledaren ge en ersättare en egen
  svarstid som löper ut senast vid aktivitetsstart. Övriga kallelser förblir
  stängda. Samma regler för uteblivna svar gäller för ersättaren.
- Q13. Sista svarstid är en generell regel för alla aktiviteter i Förena.
  Aktivitetstypens förval används automatiskt och ledaren kan ändra tiden.
  Inbjudna lag följer aktivitetens svarstid med undantag för ersättare.
- Q14. När förvalet har passerat föreslår Förena aktivitetsstart. Ledaren
  måste bekräfta en ny giltig svarstid så att mottagaren kan svara när
  kallelsen skickas.
- Q15. Den tidigare planen för att uppdatera äldre kallelser vid införandet
  utgår enligt Q24.
- Q16. Platsen reserveras direkt vid ledarens bekräftelse. Spelaren kallas
  vid arrangörens kommande schemalagda utskick för aktiviteten eller direkt
  vid bekräftelsen om utskicket redan har gått eller saknas.
- Q17. Spelaren och vårdnadshavarna ser reservationen och den planerade
  kallelsetiden i kalendern direkt. Samma post öppnas för svar vid utskicket.
- Q18. Tidskrockar med ja-svar och reservationer ger en varning vid både
  manuella val och AI-förslag. Ledaren avgör om valet ska bekräftas.
- Q19. Sex månader är standard för rättvis fördelning. Lagets ledare kan
  ändra perioden per aktivitetstyp. AI:n visar vilken period som använts.
- Q20. Vid rättvis fördelning avgör först lägst antal faktiska deltaganden,
  sedan färre erbjudanden och till sist färre återbud.
- Q21. Oregistrerad närvaro visas som okänd. Ledaren avgör vilka spelare som
  får platser där underlaget kan ändra urvalet. Övriga förslag visas
  som vanligt.
- Q22. AI:n frågar bara när tolkningen kan ändra spelarurvalet. I övriga
  fall förklarar den tolkningen direkt i förslaget. Ledaren ska också få
  återkoppling från en AI-modell redan medan policyn skrivs. MCP-verktyg
  för funktionen ingår i denna spec.
- Q23. MCP omfattar hela flödet från policygranskning till erbjudanden,
  spelarurval, ersättare och kallelser. Ledaren godkänner ändringar i Förena.
- Q24. Systemet har ännu inga användare. När den nya funktionen är klar
  ersätts dagens rotationsträning direkt utan övergångsperiod.
- Q25. Arrangören kan erbjuda platser på flera aktiviteter i ett steg.
  AI:n kan fördela spelarna över alla valda tillfällen samtidigt. Urval,
  platser, kallelser och återbud hanteras per aktivitet.
- Q26. Arbetsuppgifter hanteras separat i bemanningsschemat. Gästspelare
  och deras familjer ska kunna delta utan att schemaläggas för arbete.
- Q27. Om spelare redan har platser ska arrangören få en tydlig
  bekräftelse innan gästerna avbokas och aviseras.
- Vid slutavstämningen godkändes även aviseringar och stöd för ersättare
  vid nej och återbud, motivering av varje spelarförslag och hantering av
  stoppade utskick utan påverkan på spelarens historik (K-048–K-050).

## Obekräftade antaganden och förslag

Inga återstående förslag.

## Öppna frågor

Inga öppna frågor kvarstår.

## Bekräftelse

Användaren godkände sammanfattningen och de tre avslutande förslagen
den 21 december 2026. Q24 ersätter den tidigare övergångsregeln i Q15.
Den 22 december bekräftade användaren hur gäster ska hanteras enligt Q27.

## Lokal verifiering

Tabellen redovisar vilka delar som implementerats och prövats lokalt.
Kravens status är fortsatt Redo. Tester med en simulerad modell verifierar
hur Förena hanterar tolkningen. Den externa modellens svar på fri text
och faktisk leverans till mottagarnas telefoner och e-post är inte verifierade.

| Krav | Acceptanskriterier | Implementerat och lokalt verifierat |
| --- | --- | --- |
| K-001–005 | AK-001–005 | [Webbvy][ui] och [databastest][db] för enstaka aktiviteter, pott och kvoter. Två samtidiga databassessioner tävlade om sista platsen i två körningar. I varje körning skapades en reservation och en kallelse. |
| K-006–010 | AK-006–011 | [Urval][ai] och [API][api] för undergrupp, manuell ändring, helgens matcher, rättvisa och historik från andra lag. [Databasen][db] skiljer faktisk närvaro från kallelsesvar. |
| K-011–016 | AK-012–021 | [Principer och formulär][webb], [sparad policy][db] och [rangordning][ai] för tillfälliga instruktioner, positioner, oavgjorda val och saknade spelare. |
| K-017–022 | AK-022–028 | [Databastest][db] för återbud, uteblivet svar, kapacitet, personliga tidsgränser inklusive exakt starttid och tidigare stängda svar. |
| K-023–024 | AK-029–031 | [Enskilda aktiviteter][activity], [serier][series], [förval][defaults] och [gäster][db]. |
| K-025–026 | AK-032–034 | [Tidsfält][time], [utskicksjobb][dispatch], [försenade kallelser][delayed] och [ersättare][db]. |
| K-027 | AK-035–036 | [En aktivitet i taget][ui], avstängda veckokommandon och lokal återställning med [nya migreringar][places]. |
| K-028–029 | AK-037–039 | [Databastest][db] för schemalagt och direkt utskick, försenad kö och syskon som kallas vid olika tidpunkter. |
| K-030–031 | AK-040–041 | [Spelare och vårdnadshavare][calendar], [kalenderpost][family] och [svar per person][response] före och efter utskick. |
| K-032 | AK-042–043 | [Överlappande reservationer][db] och [varning vid val][webb]. |
| K-033–034 | AK-044–045 | [Urvalsunderlag][db] för sex och tre kalendermånader, [period i motivering][ai]. |
| K-008, K-020, K-035–036 | AK-046–051 | [Urvalstester][ai] för deltagande, erbjudanden, återbud, okänd närvaro och antal pass jämfört med andel. |
| K-037–038 | AK-052–054 | [Webbläsartester][webb] av senaste utkast och tömt fält. [API-test][api] av avbrott, modellindata och skrivskydd. Modellsvaret simulerades. |
| K-039–042 | AK-055–060 | [MCP-flöden][mcp] och [databasens godkännande][review] för katalog, samtycke, nekad åtkomst, konkurrerande ändringar och kvitto vid upprepning. |
| K-043–045 | AK-061–063 | [Flera aktiviteter][db], [justering per tillfälle][webb] och [sexton platser på åtta spelare][ai]. |
| K-046–047 | AK-064–065 | [Bemanning][db] utesluter gäster från automatisk tilldelning även efter ja. Frivillig bokning är separat. |
| K-048 | AK-066–067 | [Aviseringskö][db] för delad pott respektive kvot och [ersättarurval][ai]. |
| K-049 | AK-068 | [Jämförelsen][ai] visar båda spelarnas värden, period och avgörande kriterium. |
| K-050 | AK-069 | [Försenad kallelse][db] frigör platsen utan personlig kallelsehistorik. [Urvalsfrågan][history] utesluter stoppade utskick. |
| K-051 | AK-070–072 | [Bekräftelse och avbryt][webb], [behörighet, gästlista och aviseringar][db], [utskick][dispatch] och [MCP-granskning][mcp]. |

Webbläsarkontrollerna kördes med produktionskomponenterna på `/components`
i Chromium vid 320, 375, 390, 768 och 1280 pixlar. Behörigheter,
databasskrivningar och köhantering provades separat i lokal Supabase.
Jämförelseperioden kan väljas från en till tolv månader. Den färdiga
närvaropolicyn använder andelen egna träningspass. En fritextregel som
inte går att tillämpa på tillgängliga uppgifter behöver förtydligas.

[ui]: ../../src/components/rotation-workspace.test.tsx
[webb]: ../../scripts/browser/rotation-browser.mjs
[ai]: ../../src/lib/ai/place-selection.test.ts
[api]: ../../src/app/api/teams/[teamId]/activity-places/route.test.ts
[db]: ../../supabase/tests/activity_places_test.sql
[activity]: ../../src/app/api/activities/route.test.ts
[series]: ../../src/app/api/activity-series/route.test.ts
[defaults]: ../../supabase/tests/discipline_defaults_test.sql
[time]: ../../src/components/activity-timing-fields.test.tsx
[dispatch]: ../../src/lib/telegram-worker.test.ts
[delayed]: ../../supabase/tests/telegram_invitation_scope_test.sql
[places]: ../../supabase/migrations/20261222020000_activity_places.sql
[calendar]: ../../src/data/personal-dashboard.test.ts
[family]: ../../src/components/personal-overview.test.tsx
[response]: ../../src/app/api/activities/[activityId]/my-invitations/route.test.ts
[mcp]: ../../src/app/api/mcp/activity-workflows.test.mjs
[review]: ../../supabase/tests/activity_place_mcp_test.sql
[history]: ../../supabase/migrations/20261222040000_activity_place_reads.sql

## Ändringshistorik

- 2026-12-21: Sparade målbilden för enskilda aktiviteter och beslutet om
  gemensam pott eller platser per lag.
- 2026-12-21: Fastställde att ledarens bekräftelse reserverar platsen.
- 2026-12-21: Lade till önskemålet om AI-stöd för urval ur en undergrupp.
- 2026-12-21: Bekräftade rättvis fördelning som standard med möjlighet
  för ledaren att lägga till egna instruktioner.
- 2026-12-21: Fastställde att faktiskt deltagande väger tyngst och att
  tidigare erbjudanden och återbud också ska vägas in.
- 2026-12-21: Avgränsade historiken till samma aktivitetstyp hos alla andra
  lag i föreningen och lade till förslaget om en urvalspolicy i fritext.
- 2026-12-21: Bekräftade att lagets policy styr först och att rättvis
  fördelning avgör vid lika prioritet.
- 2026-12-21: Bekräftade de tre policyvalen och att tillfälliga instruktioner
  bara gäller en uttagning.
- 2026-12-21: Bekräftade att lagets ledare delar en urvalspolicy per
  aktivitetstyp och att AI:n automatiskt återanvänder den.
- 2026-12-21: Bekräftade att tillfälliga instruktioner går före lagets
  policy och att AI:n ska förklara hur de påverkade urvalet.
- 2026-12-21: Bekräftade att AI:n ska lämna platser öppna när den saknar
  uppgifter om efterfrågade positioner och låta ledaren komplettera förslaget.
- 2026-12-21: Bekräftade att återbud i en gemensam pott omedelbart gör
  platsen tillgänglig för alla inbjudna lag utan förtur.
- 2026-12-21: Bekräftade att obesvarade platser frigörs vid sista svarstid,
  att ledarna aviseras och att ”Ej svarat” bevaras i historiken.
- 2026-12-21: Bekräftade att ersättare kan få en egen sista svarstid
  utan att övriga kallelser öppnas igen.
- 2026-12-21: Utökade kravet på automatisk, ändringsbar sista svarstid till
  alla aktiviteter i Förena oavsett kallelsesätt.
- 2026-12-21: Bekräftade att en passerad svarstid måste ersättas med en
  giltig tid innan en kallelse får skickas.
- 2026-12-21: Dokumenterade en övergångsregel för äldre kallelser.
  Regeln utgick senare enligt Q24.
- 2026-12-21: Bekräftade när valda spelare får sina kallelser vid
  schemalagda utskick och direktutskick.
- 2026-12-21: Bekräftade att familjen ser reservationen direkt i kalendern
  och kan svara i samma post när kallelsen har skickats.
- 2026-12-21: Bekräftade att tidskrockar med ja-svar och reservationer ska
  ge en varning och att ledaren kan gå vidare med sitt val.
- 2026-12-21: Bekräftade sex månader som förval, en valbar period per
  aktivitetstyp och synliga jämförelsedatum i AI-förslaget.
- 2026-12-21: Fastställde i vilken ordning faktiskt deltagande, erbjudanden
  och återbud avgör prioriteringen vid rättvis fördelning.
- 2026-12-21: Bekräftade att AI:n ska visa var närvarounderlag saknas
  och låta ledaren avgöra de platser där det kan påverka urvalet.
- 2026-12-21: Bekräftade hur AI:n hanterar tvetydiga instruktioner. Lade
  till direkt återkoppling på policytext och MCP-verktyg i samma utkast.
- 2026-12-21: Bekräftade MCP-stöd för hela flödet med uttryckligt
  godkännande av ändringar i Förena.
- 2026-12-21: Beslutade om direkt byte när funktionen är klar. Tog bort
  övergångsregeln för äldre kallelser och förslaget om parallell drift.
- 2026-12-21: Bekräftade erbjudanden på flera aktiviteter i ett steg och
  samlade AI-förslag med fristående urval och kallelser per tillfälle.
- 2026-12-21: Bekräftade att gästplatser hålls separata från arbetsuppgifter
  och att gästspelare och deras familjer undantas från automatisk tilldelning.
- 2026-12-21: Godkände helheten inklusive K-048–K-050 och AK-066–AK-069.
  Markerade specen som Redo.
- 2026-12-22: Implementerade aktivitetsplatser, urval, kallelser och MCP-stöd. Lade till lokal verifiering per krav och acceptanskriterium.
- 2026-12-22: Lade till borttagning av enskilda erbjudanden med bekräftad avbokning och avisering enligt Q27 och K-051.
