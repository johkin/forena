---
name: forena-narvaro
description: Läs, registrera eller rätta faktisk intern närvaro för en enskild Förena-aktivitet. Använd när ledaren anger vilka personer som deltog eller vill rätta deras status.
---

1. Använd den anslutna Förena-appen och dess `search_tools`. Välj ett verifierat `teamId` och en aktivitet med `list_activities` eller `get_activity`. Om laget saknas, använd `list_my_teams` och sök för varje möjligt lag. Ange laget om precis ett kvalificerar sig. Fråga om lag eller tillfälle när valet är oklart.
2. Sök efter `get_activity_attendance` för laget. Anropa träffens `callable_via` med `name` och `arguments` enligt det aktuella schemat. Läs alla nödvändiga sidor via `nextOffset`. Matcha personerna i aktivitetens närvarolista. Fråga vid namnlikhet eller saknad person. Återge bara efterfrågade uppgifter. Närvaro är `unknown`, `present` eller `absent`. För frågor om kallelsesvar används det särskilda RSVP-verktyget om användaren har den åtkomsten. Ett ja till en kallelse räcker aldrig som närvarounderlag.
3. Läsning, en tänkt rapport och en fråga om vad som skulle sparas avslutas utan skrivning. När ledaren uttryckligen ber att registrera eller rätta, använd `save_activity_attendance` via `call_tool`. Skicka enbart uttryckligt angivna personer och deras `expected` från aktuell läsning samt begärd `attendance`. Återställ till `unknown` endast när ledaren uttryckligen vill ta bort en bedömning. Använd listans servergenererade `requestId` för beslutet. Hämta listan igen för ett nytt beslut. En okänd personstatus eller en utelämnad person får aldrig fyllas i automatiskt. Gör inga generella massändringar eller externa inlämningar.
4. Kontrollera kvittot och ange aktivitet och antal sparade. Vid transportfel återanvänd exakt samma argument och samma `requestId`. Vid konflikt, läs om listan och stäm av den nya uppgiften med ledaren före en ändrad begäran. Vid nekad behörighet, avbryt. En inställd eller ännu ej påbörjad aktivitet kan inte ändras.

Exempel med syntetiska ID:n efter uttrycklig begäran att registrera en närvarande person.

```json
{"name":"save_activity_attendance","arguments":{"teamId":"10000000-0000-4000-8000-000000000001","activityId":"30000000-0000-4000-8000-000000000001","requestId":"01aabbcc-dd00-7000-8000-000000000001","changes":[{"personId":"50000000-0000-4000-8000-000000000001","expected":"unknown","attendance":"present"}]}}
```
