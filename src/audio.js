import {normalizeIceServers,hasTurn} from '../shared/ice-servers.js';

export async function iceConfiguration(config,{signal,fetchFn=fetch,timeout=8000,onStatus=()=>{}}={}) {
  signal?.throwIfAborted();
  const iceServers=[...(config.stun?.length?[{urls:config.stun}]:[]),...(config.iceServers || [])];
  if(config.iceConfigUrl) {
    const controller=new AbortController();let timedOut=false;
    const cancel=()=>controller.abort(signal.reason);
    signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(()=>{timedOut=true;controller.abort();},timeout);
    try {
      const url=new URL(config.iceConfigUrl);
      if(url.protocol!=='https:' && !(url.protocol==='http:' && url.hostname==='127.0.0.1'))throw new Error('CONFIG_INVALID');
      const response=await fetchFn(url.href,{signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error'});
      if(!response.ok)throw new Error('CONFIG_UNAVAILABLE');
      const body=await response.text();
      if(body.length>16384)throw new Error('CONFIG_INVALID');
      let servers;
      try {servers=normalizeIceServers(JSON.parse(body).iceServers);if(!hasTurn(servers))throw new Error();}
      catch {throw new Error('CONFIG_INVALID');}
      signal?.throwIfAborted();
      iceServers.push(...servers);onStatus({code:'CONFIG_READY'});
    }catch(error){
      signal?.throwIfAborted();
      onStatus({code:timedOut?'CONFIG_TIMEOUT':['CONFIG_INVALID','CONFIG_UNAVAILABLE'].includes(error.message)?error.message:'CONFIG_UNAVAILABLE'});
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
  }
  // Legacy/custom configurations remain supported, but this shared service is
  // no longer enabled in production: it failed real allocation checks.
  if(config.openRelay && !hasTurn(iceServers)) {
    // This is the PUBLIC OpenRelay static-auth secret, published by Metered.
    // https://www.metered.ca/tools/openrelay/#turn-server-for-nextcloud-talk
    const username=String(Math.floor(Date.now()/1000)+86400)+':sozvon';
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('openrelayprojectsecret'),{name:'HMAC',hash:'SHA-1'},false,['sign']);
    const signature=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(username));
    const credential=btoa(String.fromCharCode(...new Uint8Array(signature)));
    iceServers.push({urls:['turn:staticauth.openrelay.metered.ca:80','turn:staticauth.openrelay.metered.ca:443?transport=tcp','turns:staticauth.openrelay.metered.ca:443?transport=tcp'],username,credential});
  }
  return {iceServers,iceTransportPolicy:config.iceTransportPolicy || 'all'};
}

export function microphoneConstraints(id) {
  return {audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,...(id?{deviceId:{exact:id}}:{})},video:false};
}

export function readableError(error) {
  const name=error?.name;
  if(name==='NotAllowedError') return 'Нет доступа к микрофону. Разрешите его в настройках Windows → Конфиденциальность → Микрофон.';
  if(name==='NotFoundError') return 'Микрофон не найден. Подключите его и попробуйте снова.';
  if(name==='NotReadableError') return 'Микрофон занят другим приложением или отключён в Windows.';
  if(name==='OverconstrainedError') return 'Выбранный микрофон недоступен. Выберите другой в настройках звука.';
  if(error?.type==='peer-unavailable') return 'Комната не найдена. Проверьте код и убедитесь, что создатель ещё в ней.';
  if(error?.type==='unavailable-id') return 'Не удалось создать комнату. Попробуйте ещё раз.';
  if(error?.type==='room-unreachable')return 'Сервер найден, но соединение с участником не установилось. Сеть может блокировать прямую связь. Откройте «Проверка соединения» и проверьте ретранслятор на обоих компьютерах.';
  if(['network','server-error','socket-error','socket-closed'].includes(error?.type)) return 'Сервер соединений недоступен. Проверьте интернет и попробуйте снова.';
  return error?.message || 'Не удалось подключиться. Попробуйте ещё раз.';
}
