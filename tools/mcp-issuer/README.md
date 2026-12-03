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

Läs discovery på `http://127.0.0.1:43871/.well-known/openid-configuration`. Ersätt exempeladressen med testklientens exakta HTTPS-callback. Registrera klienten via discovery-adressen för DCR med denna redirect, `token_endpoint_auth_method=none`, response type `code`, grant types `authorization_code` och `refresh_token`, samt scope `teams.read`. Använd PKCE S256 och resource `http://127.0.0.1:43871/api/mcp`. Samtyckessidan visar klient-ID, callback, resurs och behörighet. En dynamiskt registrerad klient har ingen verifierad ChatGPT-identitet.

Återanvänd samma privata katalog vid omstart. Den innehåller SQLite-tillstånd, privat RSA-nyckel och cookiehemlighet. Vid oläsbar nyckelfil avbryts starten. Paketet använder inga verkliga konton, team eller nycklar. Testinloggningen kör bara på loopback med NODE_ENV=test. Exponera aldrig testprocessen via proxy eller tunnel.

## Före anslutning till Förena

Produktionsintegration kräver en separat värd för autentisering mot giltig Supabase-webbsession, samtycke knutet till den användaren samt aktuella team- och användarkontroller vid varje resursanrop. MCP-servern måste verifiera den avsedda utfärdaren, signaturen, audience, scope och livslängden samt ha en verifierad användaravgränsad dataväg. Den här token är avsedd enbart för MCP. Ingen ny tillit införs i PostgREST.

Verifiera App Router/Vercel, DCR-begränsning och drift av nyckelrotation, delad lagring, samtidig konsumtion och återkallelse innan offentlig aktivering. SQLite-provet avser uthållighet på samma disk. En återkallad refresh-token kan inte förnya åtkomsten. En redan utfärdad JWT löper ut efter fem minuter.
