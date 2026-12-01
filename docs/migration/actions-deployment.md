# Actions-deploy av Next och Kotlin

Efter lyckad CI för en push till main kör `deploy-production.yml` befintliga
Supabase-migrationer och publicerar Edge-workers. Next-jobbet kräver också ett
godkänt `application`-jobb för aktuell main-SHA. Om CI hoppade över apptestet
publiceras ingen webbversion. Manuell dispatch av detta workflow kör endast
Supabase-jobbet.

Next byggs från roten för Vercel-projektet `forena`. Jobbet provar `/login`
på den byggda versionen före promotion till produktionsdomänerna.
Rotens `vercel.json` stänger av Vercels automatiska Git-deploy.
Kotlin är pausat i GitHub Actions för PR, push och manuella körningar.
CI behåller jobbnamnen `backend` och `native-image`; `verify` kräver att båda
är överhoppade. Applikationsjobbet kör fortsatt webbläsarproven för Next och
den separata frontendens mockade API. Manuell CI och okänd jämförelsebas kör
applikations- och databaskontrollerna.

## Återställning av Kotlin-spåret

Återställ pausändringen med en separat revert-PR. Den återställer CI-urvalet
och filnamnet `.github/workflows/deploy-kotlin.yml` för det vilande workflowet
(`deploy-kotlin.yml.disabled`). Efter en godkänd återställning krävs en lyckad
manuell CI på aktuell main-SHA med verifierad native-artefakt före manuell
Kotlin-release på samma SHA och prövning i miljön `kotlin-production`.

## Kotlin efter återaktivering

Följande release-, cache- och CI-beskrivning gäller Kotlin-spåret efter återaktivering.

VCR accepterar inte okomprimerade bildlager. `skopeo` från runnerns Ubuntu-paket
normaliserar därför först CI:s Docker-arkiv till en lokal bild med gzip-lager
och publicerar sedan den med `--preserve-digests`. Det hanterar blandade lagerformat
och hindrar återbruk av råa lager från en tidigare misslyckad uppladdning.
Bilden byggs inte om. Komprimeringen
ändrar registry-digesten men bevarar konfigurationens digest (`configDigest`),
filsystem och entrypoint. Workflowen hämtar det publicerade manifestet via dess
nya digest och kontrollerar att lagren använder gzip och att konfigurationens
digest matchar CI-metadata innan den skriver deploymentens oföränderliga
bildreferens. Dockers lokala `imageId` används
fortsatt för kontroll av originalartefakten; det kan ändras vid ompaketering
när Docker använder containerd.
Staging använder exakt deployment-URL, health och byggversion före promotion.
Verkligt inloggat browserprov krävs dessutom före produktionsaktivering av auth.

- Projekt: `prj_V1a7hd39ABj3w5ARUOATF31XMWX9` (`forena-kotlin`).
- Team: `team_hkR9c8WmDdaB7Ohge0pDlA6X` (`johkin`).
- Origin: `https://forena-kotlin.vercel.app`.
- Root Directory: reporoten. Behåll avsedd Deployment Protection.

`VERCEL_TOKEN` ligger i GitHub-miljön. Databas-/migrationscredentials,
sessionsnyckel och Resend-konfiguration ligger bara i backendens runtime-secrets.
`prepare-kotlin.mjs` kontrollerar närvaro och rätt miljö utan att exportera
hemligheterna. Publik config är en uttrycklig tillåtelselista.

## Återanvändning av byggen

`build_inputs.py` beräknar SHA-256 över spårade källfiler, sökvägar och filmoder.
Backendnyckeln omfattar backend, CI-recept och imageverifiering. Frontendnyckeln
omfattar frontend, delade komponenter, publika resurser, låsta npm-beroenden,
Node-version och valfri provaktivitet. Dokumentation och runtime-secrets ingår inte.
En ny UTC-vecka förnyar rörliga buildpack-/basimage-inputs vid nästa CI-körning.

Metadata innehåller `sourceCommit`, `verifiedCommit`, `buildInputs`, `imageId`,
`configDigest` och `migrationJarSha256`. Cachepaketet innehåller både imagen
och migrations-JAR.
Cache kan återanvändas endast för identiska inputs och måste verifieras på nytt
för aktuell commit. Release kräver linux/amd64 och exakt registry-digest.
PR-cacher får inte ersätta main-cacher. Endast ett valt native-jobb läser eller skriver
native-cachen. Det verifierar imageidentitet, byggindata och JAR-checksumma vid
cacheträff och bygger imagen vid cachemiss. JVM-sviten och native-runtimens
HTTP-/browserprov måste lyckas innan releasens SHA-bundna artefakt är klar. En ändrad eller trasig
cacheartefakt stoppar körningen. Uppdaterade bygg- och verifieringsskript ändrar
innehållsnyckeln och kräver ett första fullständigt bygge med aktuell metadata.

## Databas och aktivering

Ordinarie backendstart kör korta Liquibase-migrationer som separat owner före HTTP.
Runtime verifieras efter migration och saknar DDL/owner-medlemskap. Engångs-JAR:en
kan migrera eller verifiera grants utan auth/mejlkonfiguration och utan HTTP.
Historik och checksummor bevaras; större dataflyttar sker i separata återupptagbara jobb.

Att byta auth för befintliga användare kräver en separat identifierad och testad
kontomigrering med verksamhetskopplingar. E-postlikhet räcker inte. Den publicerade
Next-appen och dess delade beroenden finns kvar. Denna PR genomför ingen deploy,
kontomigrering, databasåterställning eller ändring av externa produktionsinställningar.

## Relevanta CI-jobb

`scripts/deploy/ci_scope.py` väljer kontroller från ändrade filsökvägar:

- Frontend och delade webbkomponenter kör applikationskontrollerna,
  inklusive Chromium med syntetiska API-svar.
- Backendkod, backendtester, kontrakt, migrationer och backendens byggverktyg
  kräver JVM- och nativejobben. Delade API-kontrakt kräver också frontendkontroller.
- Browserproven som körs mot Spring och CI:s urvals-/workflowregler kräver också
  backendverifiering. En ändring av testet får inte hoppa över själva provet.
- Supabase-schema och databastester kräver databasjobbet och
  applikationskontrollerna; Edge Function-kod kräver applikationskontrollerna.
- Dokumentation behöver inga byggen. Okända byggindata väljer alla jobb.

`verify` kräver lyckad scopeberäkning och alla valda jobb. Ett jobb får bara
vara överhoppat när scope uttryckligen anger att det inte behövs. Misslyckade,
avbrutna eller oväntat överhoppade jobb underkänns.

PR:er jämförs med sin bas. Push till `main` jämförs med den senaste lyckade
main-körningen, så att ändringar från misslyckade eller avbrutna körningar följer
med till nästa kontroll. Saknad eller icke-ancestral bas och okända byggindata
väljer alla jobb. Manuella körningar behåller full verifiering.

Oförändrat Supabase-schema kör inget databasjobb.
Frontendbygget återanvänds även i JVM- och native-jobben med samma Node-version
och innehållsnyckel som applikationsjobbet. Next-appens tester, typkontroll, lint
och produktionsbygge finns kvar i CI när dess inputs ändras, även när automatisk
deploy till den äldre sajten är avstängd.
