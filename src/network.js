export function signalingEndpoints(config){
  if(config.voiceRelayUrl)return [{host:new URL(config.voiceRelayUrl).hostname,voiceRelayUrl:config.voiceRelayUrl,label:'Сервер голосовых комнат'}];
  return [config.signaling || {},...(config.signalingFallbacks || [])].map((endpoint,index)=>({host:'0.peerjs.com',port:443,path:'/',secure:true,...endpoint,label:index?'Резервный сервер':'Основной сервер'}));
}

export function probeEndpoint(endpoint,{signal,timeout=8000,createSocket=url=>new WebSocket(url)}={}) {
  return new Promise(resolve=>{
    const host=endpoint.host;let socket,timer,settled=false;const started=performance.now();
    const finish=(ok,code)=>{
      if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);
      if(socket){socket.onopen=socket.onmessage=socket.onerror=socket.onclose=null;try{socket.close();}catch{}}
      resolve({host,label:endpoint.label,ok,code,ms:Math.round(performance.now()-started)});
    };
    const cancel=()=>finish(false,'CANCELLED');
    if(signal?.aborted){cancel();return;}
    const base=(endpoint.path || '/').replace(/\/?$/,'/');
    const ownRelay=!!endpoint.voiceRelayUrl;
    const id=crypto.randomUUID().replaceAll('-','');
    const url=ownRelay?new URL(endpoint.voiceRelayUrl):new URL(`${endpoint.secure===false?'ws':'wss'}://${host}:${endpoint.port || 443}${base}peerjs`);
    if(ownRelay){url.pathname='/rooms/'+id+crypto.randomUUID().replaceAll('-','');url.search='';url.hash='';}
    else url.search=new URLSearchParams({key:endpoint.key || 'peerjs',id:'sozvon-'+id,token:crypto.randomUUID(),version:'1.5.5'});
    timer=setTimeout(()=>finish(false,'TIMEOUT'),timeout);
    signal?.addEventListener('abort',cancel,{once:true});
    try {
      socket=createSocket(url.href);
      if(ownRelay)socket.onopen=()=>{try{socket.send(JSON.stringify({type:'hello',v:1,id,name:'Проверка связи',host:true}));}catch{finish(false,'CONNECTION_FAILED');}};
      socket.onmessage=event=>{try{
        const data=JSON.parse(event.data);
        if(ownRelay){
          if(data.type==='welcome' && data.selfId===id && data.hostId===id && Array.isArray(data.members) && data.members.some(p=>p?.id===id))finish(true,'OPEN');
          else finish(false,data.type==='error'?'SERVER_REJECTED':'INVALID_REPLY');
        }else if(data.type==='OPEN')finish(true,'OPEN');else if(['ERROR','ID-TAKEN','INVALID-KEY'].includes(data.type))finish(false,'SERVER_REJECTED');
      }catch{finish(false,'INVALID_REPLY');}};
      socket.onerror=()=>finish(false,'CONNECTION_FAILED');socket.onclose=()=>finish(false,'CONNECTION_CLOSED');
    }catch{finish(false,'CONNECTION_FAILED');}
  });
}

export function networkAdvice(code='') {
  if(/NAME_NOT_RESOLVED|DNS_/.test(code))return 'Не удалось определить адрес сервера. Нажмите «Восстановить соединение»: приложение попробует другой способ поиска адреса.';
  if(/PROXY_|TUNNEL_CONNECTION_FAILED/.test(code))return 'Прокси не пропускает подключение. Нажмите «Восстановить соединение», чтобы попробовать прямой доступ только для этого приложения.';
  if(/CERT_|SSL_/.test(code))return 'Не удалось проверить защищённое соединение. Проверьте дату и время Windows. Фильтрация HTTPS антивирусом также может мешать.';
  if(/INTERNET_DISCONNECTED/.test(code))return 'Windows сообщает, что подключения к интернету нет. Подключитесь к сети и повторите проверку.';
  return 'Сеть не пропускает соединение или сервер не отвечает. Скопируйте отчёт, чтобы разобраться в причине. Для сравнения можно проверить через точку доступа телефона.';
}

export function nativeError(info){const errors=info?.events || [];return errors.findLast(e=>e.code!=='net::ERR_FAILED')?.code || errors.at(-1)?.code;}

export function makeNetworkReport({version,results=[],native={},stage='',relay}={}) {
  const clean=value=>String(value || '').replace(/[^a-zA-Z0-9._: -]/g,'').slice(0,100);
  return ['Prosto Sozvon '+clean(version),new Date().toISOString(),'Stage: '+clean(stage),
    ...results.map(r=>`${clean(r.host)}: ${r.ok?'OPEN':clean(r.code)} (${Number(r.ms)||0} ms)`),
    ...(relay?[`Relay: ${clean(relay.code)} (${Number(relay.ms)||0} ms)`,...(relay.errors || []).map(e=>'TURN error: '+(Number(e.code)||0))]:[]),
    ...(native.events || []).map(e=>`${clean(e.host)}: ${clean(e.code)}`),
    ...(native.httpChecks || []).map(e=>`${clean(e.host)}: HTTPS ${Number(e.status)||0}`),
    'Network mode: '+clean(native.mode || 'system')].join('\n');
}
