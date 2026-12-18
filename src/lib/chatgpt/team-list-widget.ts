export const widgetHtml = `<!doctype html>
<html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Mina lag</title><style>
:root {color-scheme:light dark;font:100%/1.5 system-ui,sans-serif}body{margin:0;padding:1rem;overflow-wrap:anywhere}
h1{font:600 1.6rem/1.2 Georgia,serif;margin:0 0 .75rem}p{margin:.25rem 0}ul{padding:0;list-style:none;margin:0}
li{border-inline-start:.25rem solid #448576;padding:.5rem .8rem;margin:.5rem 0;background:color-mix(in srgb,currentColor 5%,transparent)}
li strong,li small{display:block}
</style></head><body><main><h1>Mina lag</h1><div aria-live="polite"><p id="status">Hämtar dina lag …</p><ul id="teams" role="list"></ul></div></main>
<script>
const send = message => parent.postMessage({jsonrpc:'2.0', ...message}, '*');
const statusLine = document.getElementById('status');
const list = document.getElementById('teams');
let canCallTools = false;
let requestId = 1;
let pending = null;
const overview = document.createElement('p');
overview.style.whiteSpace = 'pre-line';

window.addEventListener('message', event => {
  const message = event.data;
  if (event.source !== parent || message?.jsonrpc !== '2.0') return;
  if (message.id === 1 && message.result) {
    canCallTools = Boolean(message.result.hostCapabilities?.serverTools);
    send({method:'ui/notifications/initialized', params:{}});
    return;
  }
  if (pending !== null && message.id === pending) {
    pending = null;
    overview.textContent = message.result?.content?.find(part => part.type === 'text')?.text || 'Lagöversikten kunde inte hämtas.';
    return;
  }
  if (message.method !== 'ui/notifications/tool-result') return;
  pending = null;
  overview.textContent = '';
  list.replaceChildren();
  const teams = message.params?.structuredContent?.teams;
  if (message.params?.isError || !Array.isArray(teams)) {
    statusLine.textContent = 'Laglistan kunde inte hämtas.';
    return;
  }
  statusLine.textContent = teams.length ? teams.length + ' lag' : 'Du har inga lag att visa just nu.';
  for (const team of teams) {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = team.name;
    item.append(title);
    const context = [team.club, team.section].filter(Boolean).join(' · ');
    if (context) {
      const detail = document.createElement('small');
      detail.textContent = context;
      item.append(detail);
    }
    if (canCallTools && team.id) {
      const button = document.createElement('button');
      button.textContent = 'Visa lagöversikt';
      button.setAttribute('aria-label', 'Visa lagöversikt för ' + team.name);
      button.onclick = () => {
        item.append(overview);
        pending = ++requestId;
        overview.textContent = 'Hämtar lagöversikten …';
        send({id:pending, method:'tools/call', params:{name:'call_tool', arguments:{name:'get_team_overview', arguments:{teamId:team.id}}}});
      };
      item.append(button);
    }
    list.append(item);
  }
});
send({id:1, method:'ui/initialize', params:{appInfo:{name:'Förena – Mina lag',version:'1.0.0'},appCapabilities:{},protocolVersion:'2026-01-26'}});
new ResizeObserver(() => send({method:'ui/notifications/size-changed', params:{height:document.body.offsetHeight}})).observe(document.body);
</script></body></html>`;
