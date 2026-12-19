# Isolerad MCP-utfärdare

Detta paket kör oidc-provider 9.15.1 i en separat Node 24-process. Start kräver ett uttryckligt lokalt kommando. Nästa appstart, bygg och deploy aktiverar ingen utfärdare.

Kör från `tools/mcp-issuer` med ledig loopbackport 43871:

```sh
npm ci
npm test
```

Kontraktstestet startar den riktiga lokala processen, följer discovery, registrerar en publik klient och skickar formulären för syntetisk inloggning och samtycke. Det stoppar processen, startar en ny med samma privata katalog och verifierar refresh utan nytt resursargument mot discovery-nyckeln. Både första och förnyade JWT kontrolleras för signatur, exakt audience, användare, klient och scope. Testet kontrollerar även återkallelse och avvisade kontraktsvärden.

För en manuell körning med en syntetisk klient:

```sh
state=$(mktemp -d)
NODE_ENV=test node local.mjs "$state" https://client.example/callback
```

Läs discovery på `http://127.0.0.1:43871/.well-known/openid-configuration`. Ersätt exempeladressen med testklientens exakta HTTPS-callback. Registrera klienten via discovery-adressen för DCR med denna redirect, `token_endpoint_auth_method=none`, response type `code`, grant types `authorization_code` och `refresh_token`, och begär `user.read user.write` vid auktorisering. Använd PKCE S256 och resource `http://127.0.0.1:43871/api/mcp`. Samtyckessidan visar klient-ID, callback, resurs och behörighet. En dynamiskt registrerad klient har ingen verifierad ChatGPT-identitet.

Återanvänd samma privata katalog vid omstart. Den innehåller SQLite-tillstånd, privat RSA-nyckel och cookiehemlighet. Vid oläsbar nyckelfil avbryts starten. Paketet använder inga verkliga konton, team eller nycklar. Testinloggningen kör bara på loopback med NODE_ENV=test. Exponera aldrig testprocessen via proxy eller tunnel.

## Före anslutning till Förena

Produktionsintegration kräver en separat värd för autentisering mot giltig Supabase-webbsession, samtycke knutet till den användaren samt aktuella team- och användarkontroller vid varje resursanrop. MCP-servern måste verifiera den avsedda utfärdaren, signaturen, audience, scope och livslängden samt ha en verifierad användaravgränsad dataväg. Den här token är avsedd enbart för MCP. Ingen ny tillit införs i PostgREST.

Verifiera App Router/Vercel, DCR-begränsning och drift av nyckelrotation, delad lagring, samtidig konsumtion och återkallelse innan offentlig aktivering. SQLite-provet avser uthållighet på samma disk. En återkallad refresh-token kan inte förnya åtkomsten. En redan utfärdad JWT löper ut efter fem minuter.

## Separat testvärd för ChatGPT

`preview.mjs` är en separat ingång för en ensam Node 24-process bakom en lokal
TLS-proxy. Processen lyssnar endast på 127.0.0.1:43872. Den startas med
`FORENA_SYNTHETIC_PREVIEW=enabled node preview.mjs /absolut/sökväg/config.json`.
Ordinarie Next-start startar ingen sådan process. Använd en separat Next-instans
och ett separat Supabase-projekt med enbart syntetiska uppgifter, samma
Supabase-URL och publicerbara nyckel i båda processerna. Testkontot ska redan
ha lösenord, aktuellt lagmedlemskap och team.view. Använd lösenordsflödet och en lokal brevlådesänka för testprojektets e-post.

Montera konfigurationen från testvärdens hemlighetshanterare (0600) och en
beständig privat katalog (0700) på krypterad volym. SQLite innehåller
klientregistreringar, grants och kortlivade användartoken. Ange följande fält:

| Fält | Värde |
| --- | --- |
| origin | Testvärdens exakta HTTPS-origin utan avslutande snedstreck |
| redirect | Exakt HTTPS-callback som visas i ChatGPT:s anslutningsvy |
| supabaseUrl, publishableKey | Det separata testprojektets HTTPS-origin och sb_publishable_-nyckel |
| userId, teamId | Tillåtet syntetiskt konto och lag |
| directory | Absolut sökväg på privat beständig volym |
| jwks, cookieKeys | Privat RS256-JWKS med kid, alg och minst en privat cookienyckel med minst 32 slumpbyte kodade som hex |

Skapa separata nycklar för miljön, till exempel med Node crypto.generateKeyPairSync
(RSA, 3072 bitar), privateKey.export({ format: 'jwk' }) och crypto.randomBytes.
Behåll nycklar och volym vid omstart. Vid rotation kan gamla verifieringsnycklar
behövas under aktiva tokens livstid. Använd en ny privat katalog och nya nycklar
om testprojekt, callback eller tillåtet konto/lag byts.

På en särskild testdomän ska TLS-proxyn behålla Host. Led /login inklusive
Next-formulärets POST, /_next/* och ordinarie webbassets till den privata
Next-processen på 127.0.0.1:43005, startad med FORENA_SYNTHETIC_PREVIEW=enabled.
Utfärdaren hämtar samtyckesvyn från /oauth/preview-consent över loopback.
Den sökvägen behöver bara nås internt. Led exakt /api/mcp, /.well-known/oauth-protected-resource/api/mcp,
de båda discovery-adresserna under /.well-known, /interaction/* och utfärdarens
/auth, /auth/*, /reg, /token, /token/revocation samt /jwks till preview-processen.
Tillåt endast dessa vägar. Skydda publik registrering med en anropsgräns i
testvärdens proxy. Publicera aldrig local.mjs eller port 43871.
Båda värdprocesserna och Supabase måste kunna ta emot sina respektive anrop.

Anslut i ChatGPT med testvärdens /api/mcp, OAuth och automatisk
klientregistrering. Hämta callback från just den anslutningsvyn innan
konfigurationen färdigställs. Logga in med testkontot, kontrollera lag-id och
godkänn läsåtkomst. Be om de syntetiska lagmedlemmarnas visningsnamn med get_team_member_names.
Prova sedan ett annat syntetiskt lag-id och kontrollera att åtkomst nekas.
[OpenAI om autentisering](https://developers.openai.com/plugins/build/auth)

MCP-token gäller i fem minuter. En grant kan bara använda Supabase-sessionens
redan utfärdade access token. Vid utgång krävs nytt webbsamtycke. Ingen
Supabase-refresh-token sparas. Varje läsning validerar användaren via getUser,
aktuellt medlemskap och team.view och hämtar namnen med användarens RLS.
En saknad eller utgången bindning ger 401.

För ett helt lokalt webbläsarprov använder preview-smoke.mjs repots syntetiska
Supabase-seed. Använd HTTPS på 127.0.0.1:44433 med lokal callback https://localhost:44435/callback
och dirigera den enbart till en tom lokal svarssida. Ange seedens testledare
och lag i config.json. Lita på den lokala certifikatutfärdaren med
NODE_EXTRA_CA_CERTS och kör `node preview-smoke.mjs` efter npm ci i både roten
och detta paket. CHROMIUM_PATH kan peka på en installerad Chromium. Provet
går via ordinarie lösenordsformulär, avbryter och godkänner i separata sessioner,
växlar koden och anropar verktyget med MCP:s klient-SDK.

För denna lokala topologi finns `local-smoke-proxy.mjs`. Kör med NODE_ENV=test
och sökvägar till en privat TLS-nyckel och ett lokalt betrott certifikat med
IP-SAN 127.0.0.1 och DNS-SAN localhost. Proxyn kopplar 44433 till preview-processen och Next på
127.0.0.1:43005 samt 44434 till lokal Supabase på 127.0.0.1:54321. Använd
https://127.0.0.1:44434 för Supabase i båda processerna och konfigurera
NODE_EXTRA_CA_CERTS för Node. Certifikatet och testets callback gäller enbart
det lokala provet.

Läs in `smoke-team.sql` i den disponibla lokala seeddatabasen före provet.
Det lägger till ett andra syntetiskt lag med medlemskap och behörighet för
testledaren. På den separata testvärden gäller MCP-samtycket ett lag. I Next gäller samtycket de lag där kontot har aktuell behörighet.

För Next med `FORENA_SMOKE_TARGET=next`, kör även
`node preview-smoke.mjs --matrix` med samma lokala seed. Provet ansluter till
`/api/mcp`, godkänner laglistan utan lagval och läser med en förnyad token.
Chromium visar resultatet och tomläget i en isolerad MCP Apps-testvärd.

Matrisen begär Läs och Ändra tillsammans och provar tre separata godkännanden för samma registrerade klient: enbart Läs, enbart Ändra och båda.
