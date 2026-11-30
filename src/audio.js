export async function iceConfiguration(config) {
  const iceServers=[...(config.stun?.length?[{urls:config.stun}]:[]),...(config.iceServers || [])];
  if(config.openRelay) {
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
  if(['network','server-error','socket-error','socket-closed'].includes(error?.type)) return 'Сервер соединений недоступен. Проверьте интернет и попробуйте снова.';
  return error?.message || 'Не удалось подключиться. Попробуйте ещё раз.';
}
