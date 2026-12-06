// Only RTC fields cross the public endpoint. Account/API keys never belong here.
export function normalizeIceServers(value) {
  if(!Array.isArray(value) || !value.length || value.length>12)throw new Error('Invalid ICE servers');
  return value.map(server=>{
    const urls=typeof server?.urls==='string'?[server.urls]:server?.urls;
    if(!Array.isArray(urls) || !urls.length || urls.length>8 || urls.some(url=>typeof url!=='string' || url.length>256 || !/^(?:stun|stuns|turn|turns):[a-zA-Z0-9.-]+(?::\d{1,5})?(?:\?transport=(?:udp|tcp))?$/.test(url)))throw new Error('Invalid ICE URL');
    const normalized={urls:[...urls]};
    if(urls.some(url=>/^turns?:/.test(url))) {
      if(typeof server.username!=='string' || !server.username.length || server.username.length>256 || typeof server.credential!=='string' || !server.credential.length || server.credential.length>512)throw new Error('Invalid TURN credential');
      normalized.username=server.username;normalized.credential=server.credential;
    }
    return normalized;
  });
}
export const hasTurn=servers=>servers.some(server=>(typeof server.urls==='string'?[server.urls]:server.urls || []).some(url=>/^turns?:/.test(url)));
