# Signaler från capabilities

En capability returnerar en strukturerad `CapabilitySignal` från
`evaluateSignal(context)`: stabil typ, allvarlighetsgrad, rubrik, förklaring,
fakta och tillåtna applikationsåtgärder. Implementation och text ägs av
capability-koden. Den gemensamma infrastrukturen känner inte till sportregler
eller räknar fram spelarbrist med AI.

`targetTeamSize` är första implementationen. En publicerad, framtida match med
önskad truppstorlek och spelarkallelser ger en signal när för få spelare tackat
ja och den första konfigurerade kontrolltidpunkten har passerat. Importerade
aktiviteter och andra aktivitetstyper undantas. Inlånade
spelare med explicit deltagarroll ingår. Signalen fungerar även när
notifieringar är avstängda och efter att notifieringscheckpoints har förbrukats.
Den blir en varning under sista dygnet; tidigare visas den som information.

## Lagring och livscykel

`public.capability_signals` lagrar aktuell status, senaste fakta och åtgärder,
upptäckt/utvärdering, revision och episod. En unik nyckel för aktivitet +
disciplin + capability + signaltyp gör upprepade utvärderingar idempotenta.
`public.signal_actions` bevarar utförda påminnelser, fler spelarkallelser och
avfärdningar med aktör, tidpunkt, episod och resultat. Resultatet `queued`
betyder kölagt för leverans; det är inget bevis på mottagen push eller e-post.

- **active**: ett problem behöver fortfarande hanteras.
- **dismissed**: en behörig ledare har avfärdat signalen för hela laget.
  Fortsatta utvärderingar bevarar avfärdningen och nya signalnotiser undertrycks.
- **resolved**: capabilityn ger inte längre någon signal. Vid återkomst
  återaktiveras samma rad med en ny episod och tidigare avfärdning nollställs.

En påminnelse löser inte problemet. Senaste åtgärden visas och ny påminnelse
föreslås först efter en timme. Efter svarstid eller när alla spelare svarat
föreslås endast fler kallelser. Åtgärdshistoriken återanvänder befintliga
kommandons transaktioner; en klickad knapp registreras inte som utförd åtgärd.
Aktivitetens start, inställning, ändrad typ eller disciplin och borttagna
förutsättningar avslutar signalen vid nästa lyckade utvärdering. Fysiskt
borttagna aktiviteter tar bort tillhörande signaler/historik genom FK-cascade.

## Utvärdering och samtidighet

Aktiviteter, kallelsesvar/-roller, disciplinvärden, medlemskap och
sektionens disciplinändringar markerar aktivitetens enda beständiga
utvärderingsplats i `private.signal_evaluation_queue`. Befintliga framtida
aktiviteter inkluderas vid migreringen. Inga notifieringsregler skapas för dem.

Ändrade kallelsesvar publicerar `activity.invitation_response_changed` i
`private.activity_domain_events` i samma transaktion som svaret. Payload innehåller
kallelse/person-ID och föregående/nytt svar, inga kommentarer. Oförändrade svar
publicerar inget event. Skrivningen invalidierar också pågående utvärderingar
omedelbart genom indatas revision; den väntar inte på eventkonsumenten.

`scheduled-task-worker` behandlar disciplinhändelser och konsumerar därefter högst
500 svarshändelser. Signalprenumerantens köläggning och kvittens är atomära i
`consume_signal_domain_events`; misslyckade transaktioner lämnar händelserna
obehandlade. Varje händelse har en separat `signal_processed_at`, inte en global
kvittens för framtida prenumeranter. Denna första prenumerant använder en privat
Postgres-tabell; Realtime och extern meddelandebroker ingår inte. Behandlade
händelser rensas efter sju dagar i batcher om högst 500; obehandlade bevaras.

Arbetaren utvärderar högst 500 signalaktiviteter per anrop, i batcher om högst
100. Flera ändringar samlas i samma aktivitetsplats och capabilityn läser aktuella
fakta. Minutkörningen plockar endast upp förfallet arbete. Efter lyckad utvärdering
anger capabilityn `nextSignalEvaluationAt(context)`: nästa kontrolltidpunkt,
varningsnivå, svarstid, slut på påminnelsens spärrtid eller aktivitetens start.
Ingen utvärdering bokas varje minut. Aktiviteter utan målantal eller spelarkallelser
får ingen ny kontroll förrän underlaget ändras. Lösta signaler efter sista
kontrolltidpunkten väntar också på ändringar. Nästa tid kan vara `null`; en tom
revisionsplats bevaras för att förhindra att revisionen återställs och för att
stödja färska åtgärdskontroller.

Dataadaptern levererar aktuella, behörigt lästa fakta och det versionsbundna
paketets definition. Capabilityn bedömer dessa utan databasåtkomst. En tom
lyckad utvärdering avslutar tidigare signaler för aktiviteten. Saknad runtime
eller misslyckad läsning/sparning är ett fel, aldrig bevis på ett löst problem;
claimens enminutslease lämnar arbetet möjligt att försöka igen. Denna lease
är en återförsökstid vid avbruten körning, inte periodisk domänutvärdering.

Ändrade indata och nya claims ökar utvärderingsrevisionen. Sparandet avvisar
äldre resultat atomärt. Påminnelseknappen utvärderar capabilityn igen på servern;
den slutliga transaktionen verifierar både signalens och indatas revision,
behörighet och påminnelsens förutsättningar. Inga färdiga outbox-meddelanden
omprövas eller tas bort. Avfärdningen påverkar endast framtida notifieringsbeslut.

## Åtkomst och visning

Läsning och avfärdning kräver `invitation.manage` för signalens eget lag.
RLS begränsar även direkt läsning av båda offentliga tabellerna; klienter kan
inte skriva fakta, status eller historik direkt. Utvärderings-RPC:er kan bara
anropas av service role. Familjens kallelseåtkomst ger ingen signalåtkomst.

Lagöversiktens **För laget** visar rubrik, faktaförklaring, aktivitetslänk,
berörda åtgärder och senaste åtgärd. Närvaro behåller högsta prioritet.
Påminnelse och gemensam avfärdning granskas före utförandet. Fler kallelser
öppnar den befintliga aktivitetsdialogens deltagarval och förhandsgranskning.

Lagassistenten läser samma behörighetskontrollerade signaler som strukturerad
kontext. Den kan förklara och föreslå befintliga åtgärder; den får inget nytt
skrivverktyg. Utvärderingstid och begränsat urval följer med, och misslyckad
signalläsning markeras uttryckligen som otillgänglig.

## Lokalt prov av kallelsesvar och signal

Workerns interna `SignalWork` har tre operationer: konsumera svarshändelser,
hämta aktiviteter för utvärdering och spara revisionsbundna beslut.
`postgresSignalWork` binder dem till befintliga RPC-funktioner. Disciplinens
versionsbundna definition väljer regelimplementation. Regeln får fakta och
lämnar signalförslag. Flera svar får därför resultera i en enda omräkning av
aktivitetens aktuella läge. Händelsekvittensen betyder att arbetet är kölagt;
den slutliga signalen och nästa utvärderingstid sparas tillsammans senare.

Kör följande från repots rot med Node 24, Docker och Supabase CLI. Provet
behöver en tom lokal databas med projektnamnet `forena-rsvp-pilot`. Endast
databasen startas. Testet använder separata Postgres-sessioner för skrivning,
konkurrerande workers och återkörning.

```sh
pilot_dir=$(mktemp -d)
mkdir "$pilot_dir/supabase"
cp -R supabase/migrations supabase/tests "$pilot_dir/supabase/"
sed 's/^project_id = .*/project_id = "forena-rsvp-pilot"/' supabase/config.toml > "$pilot_dir/supabase/config.toml"
supabase db start --workdir "$pilot_dir"
node scripts/probes/rsvp-signals.mjs
supabase stop --workdir "$pilot_dir" --no-backup
```

## Truppsignal i MCP

Sedan #265 publicerar kallelsesvaret en domänhändelse och den beständiga kön
leder vidare till `scheduled-task-worker`, som använder TypeScript-regeln i
`_shared/target-team-size.ts`. Målantal, antal ja och passerad kontrolltid
avgör om det saknas spelare.
Webbens **För laget** läser det sparade resultatet via `read_team_signals`.

Det nya läsverktyget `get_capability_signals` på `/api/mcp` läser samma
tabell genom användarens Supabase-session och tabellens RLS. Det filtrerar på
det godkända laget, `active`, `targetTeamSize` och `team_size_shortage`.
Precis som webbens läsning krävs också en publicerad, framtida aktivitet med
lokal källa och signalens disciplin i lagets aktuella sektion. Det gäller även
medan en ändring väntar på utvärdering.
Svaret innehåller högst 25 signaler, senast upptäckta först.

## Tidskrockar i lagkalendern

`readTeamSignals` i [capability-signals.ts](../src/lib/capability-signals.ts)
ger **För laget** och lagassistenten samma signaler. Den kombinerar lagrade
aktivitetssignaler med `rotationTraining` och dess `accepted_time_conflict`.
En krock kan gälla två olika arrangerande lag. Den räknas därför fram vid
läsningen för det ordinarie laget. Vi undviker att lagra namn och status
på en annan arrangörs aktivitet eller ge den arrangören tillgång till dem.
När ett svar ändras, en kallelse tas bort eller en aktivitet ställs in försvinner
varningen vid nästa läsning. Den har inga skrivåtgärder.

[Veckovyn och signalen](../src/lib/rotation-calendar.ts) använder samma regel
för två ja-svar från samma spelare med överlappande tider. Ett slut exakt
vid nästa start räknas inte. Samlingstid och restid ingår inte. Veckovyn
visar även historik. Signalen avser pågående och kommande aktiviteter.
Assistenten får spelarens visningsnamn, båda aktiviteternas rubriker, lag
och tider. Inga andra spelares svar eller kontaktuppgifter följer med.

[read_rotation_calendar](../supabase/migrations/20261215030000_rotation_calendar.sql)
kräver `team.view` och `invitation.manage` för det ordinarie laget. Lagets
spelarmedlemskap prövas på aktivitetens lokala startdatum. Andra klubblags
träningar och matcher kräver en tillgänglig kallelse för en sådan spelare.
Ett angivet startdatum väljer sju lokala kalenderdygn. Utan startdatum
returneras enbart ja-svar för signalberäkningen. Funktionen loggar läsningen
utan spelarnamn. Befintliga behörigheter för kallelser, närvaro och MCP
ändras inte.
