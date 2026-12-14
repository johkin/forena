---
name: forena-aktiviteter
description: Använd Förena för att hitta, läsa, skapa, ändra eller ta bort ett lags aktiviteter och veckoserier. Använd när användaren planerar kalendern eller vill granska en aktivitetsändring.
---

Använd den anslutna Förena-appen. Sök först med `search_tools` efter operationens namn. Läs träffens aktuella `inputSchema` och använd dess `callable_via` med `name` och `arguments`. En tom sökning eller ett behörighetsfel ska aldrig kringgås via en annan anslutning.

1. Identifiera laget med `list_my_teams` om användaren inte gett ett verifierat lag-ID. Verifiera operationens tillgänglighet med `search_tools` för respektive `teamId`. Om precis ett lag passar, ange namnet och använd dess faktiska ID. Fråga vid flera möjliga lag eller ofullständigt underlag.
2. Läs kalendern med `list_activities`. Använd `from` och `through` för en uttrycklig period och fortsätt med `nextOffset` när fler träffar behövs. Läs detaljer med `get_activity`. För en serie, läs `get_activity_series` med seriens ID och följ alla relevanta sidor. Klarlägg vilken aktivitet användaren menar om flera matchar.
3. Vid skapande, läs `list_activity_types`. Matcha aktivitetstypen mot lagets verkliga ID. Klarlägg datum, lokal starttid, varaktighet och plats. Förhandsvisa med `stage_tool` och `create_activity`. Skapa en veckoserie bara vid uttrycklig begäran med slutdatum och veckodagar (1 för måndag till 7 för söndag).
4. Vid ändring eller borttagning, använd `stage_tool` med `update_activity` eller `delete_activity`. Bekräfta avsikten om serien är oklar. Välj `extent: "occurrence"` för ett tillfälle. Använd `"following"` för det valda och följande redigerbara tillfällen. Ange bara de fält som ska ändras. Vid tidsändring ange hela den önskade tiden inklusive eventuell samling. Kontrollera omfattningen innan du beskriver ändringen som en hel serie.
5. Visa klubb, lag, typ, titel, plats, lokala tider med tidszon, exakt antal, alla berörda datum och eventuella undantag. Skilj borttagning från inställning per datum. Ge användaren verktygets `reviewUrl` för att granska och godkänna i Förena. Ett förslag kan öppnas igen inom 30 minuter. Låt användaren själv använda godkännandeknappen. Rapportera sparat först efter kvitto. Vid ändrat underlag behövs ett nytt förslag och ett nytt beslut.

Exempel på själva kataloganropet med syntetiska ID:n. Hämta riktiga ID:n från verktygen.

```json
{"name":"create_activity","arguments":{"teamId":"10000000-0000-4000-8000-000000000001","activityTypeId":"20000000-0000-4000-8000-000000000001","title":"Träning","location":"Hall A","startsOn":"2027-03-21","startTime":"18:00","durationMinutes":60,"weekly":{"endsOn":"2027-04-04","weekdays":[7]}}}
```
