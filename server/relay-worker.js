import {normalizeIceServers,hasTurn} from '../shared/ice-servers.js';
// A fixed upstream keeps direct clients and fallback clients in the same rooms.
// No audio, credentials or message bodies are logged or stored here.
export async function handle(request, upstreamFetch = fetch, env = {}) {
  const url = new URL(request.url);
  if (request.method !== 'GET') return new Response('Method not allowed', {status: 405});
  if (url.pathname === '/ice') {
    const headers={'access-control-allow-origin':'*','cache-control':'no-store','content-type':'application/json'};
    try {
      if(typeof env.TURN_ICE_SERVERS!=='string' || env.TURN_ICE_SERVERS.length>16384)throw new Error();
      const iceServers=normalizeIceServers(JSON.parse(env.TURN_ICE_SERVERS));
      if(!hasTurn(iceServers))throw new Error();
      return Response.json({iceServers},{headers});
    }catch{return Response.json({error:'RELAY_NOT_CONFIGURED'},{status:503,headers});}
  }
  if (url.pathname === '/') return new Response('Просто созвон — резервное соединение. Аудио через этот сервер не передаётся.', {headers: {'content-type': 'text/plain; charset=utf-8'}});
  if (url.pathname !== '/peerjs') return new Response('Not found', {status: 404});
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket required', {status: 426});
  const params = url.searchParams;
  if (params.get('key') !== 'peerjs' || !/^sozvon-[a-f0-9]{32}$/.test(params.get('id') || '') || !/^[a-zA-Z0-9_-]{1,128}$/.test(params.get('token') || '')) {
    return new Response('Invalid connection', {status: 400});
  }
  const upstream = new URL('https://0.peerjs.com/peerjs');
  for (const key of ['key', 'id', 'token']) upstream.searchParams.set(key, params.get(key));
  try {
    // Deliberately don't forward cookies or Sites authentication to PeerJS.
    const response = await upstreamFetch(upstream.toString(), {headers: {Upgrade: 'websocket'}, redirect: 'manual'});
    if (response.status !== 101 || !response.webSocket) return new Response('Signaling upstream unavailable', {status: 502,headers:{'x-upstream-status':String(response.status)}});
    return response;
  } catch(error) {
    console.error('Signaling fetch failed:',String(error?.message || error?.name).replace(/https?:\/\/\S+/g,'[upstream]').slice(0,200));
    return new Response('Signaling upstream unavailable', {status: 502,headers:{'x-upstream-status':'fetch-error','x-upstream-error':encodeURIComponent(String(error?.message || error?.name).replace(/https?:\/\/\S+/g,'[upstream]').slice(0,200))}});
  }
}
export default {fetch: (request,env) => handle(request,fetch,env)};
