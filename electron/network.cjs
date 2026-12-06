function createNetworkMonitor({session,app,hosts,canRepair,now=Date.now}) {
  const allowed=new Set(hosts);let events=[],httpChecks=[],dnsOverride=false,proxyOverride=false,repairing=false,generation=0,diagnosing=null,probeAbort=null;
  const mode=()=>[dnsOverride?'alternate-dns':'',proxyOverride?'direct-proxy':''].filter(Boolean).join('+') || 'system';
  const record=(host,code)=>{if(!allowed.has(host) || !/^net::ERR_[A-Z0-9_]+$/.test(code) || code==='net::ERR_ABORTED')return;events.push({host,code,time:now()});events=events.slice(-24);};
  const snapshot=()=>({events:events.map(e=>({...e})),httpChecks:httpChecks.map(e=>({...e})),mode:mode()});
  const clear=()=>{generation++;events=[];httpChecks=[];probeAbort?.abort();probeAbort=null;diagnosing=null;};
  session.webRequest.onErrorOccurred({urls:['wss://*/*','ws://127.0.0.1/*']},details=>{
    let host;try{host=new URL(details.url).hostname;}catch{return;}
    record(host,details.error);
  });
  const recent=()=>events.filter(event=>now()-event.time<60000);
  return {
    snapshot,clear,
    diagnose(){
      if(diagnosing)return diagnosing;
      const current=generation;const controller=new AbortController();probeAbort=controller;let expired=false;
      const deadline=setTimeout(()=>{expired=true;controller.abort();},6000);
      const task=Promise.all(hosts.map(async host=>{
        try{
          // Chromium reduces failed WebSocket handshakes to ERR_FAILED. A small
          // HTTPS request through the SAME session exposes DNS/proxy/TLS errors.
          const response=await session.fetch('https://'+host+'/',{method:'HEAD',credentials:'omit',redirect:'manual',signal:controller.signal});
          if(current===generation)httpChecks=httpChecks.filter(check=>check.host!==host).concat({host,status:response.status,time:now()});
        }catch(error){if(current===generation){const code=String(error?.message).match(/net::ERR_[A-Z0-9_]+/)?.[0];if(code)record(host,code);else if(expired)record(host,'net::ERR_TIMED_OUT');}}
      })).then(snapshot).finally(()=>{clearTimeout(deadline);if(diagnosing===task){diagnosing=null;probeAbort=null;}});
      diagnosing=task;return task;
    },
    async repair(){
      if(!canRepair() || repairing)return {changed:false,message:'Завершите подключение или звонок перед восстановлением сети.'};
      const failures=recent();const dns=failures.some(e=>/NAME_NOT_RESOLVED|DNS_/.test(e.code));
      const proxy=failures.some(e=>/PROXY_|TUNNEL_CONNECTION_FAILED/.test(e.code));
      if(!dns && !proxy)return {changed:false,message:'Автоматически исправить эту ошибку нельзя. Скопируйте отчёт о соединении.'};
      repairing=true;
      try {
        if(dns){app.configureHostResolver({enableBuiltInResolver:true,secureDnsMode:'automatic',secureDnsServers:['https://dns.google/dns-query','https://cloudflare-dns.com/dns-query']});dnsOverride=true;await session.clearHostResolverCache();}
        if(proxy){await session.setProxy({mode:'direct'});proxyOverride=true;await session.closeAllConnections();}
        clear();
        return {changed:true,message:'Параметры изменены только для приложения. Проверяем соединение ещё раз.'};
      }finally{repairing=false;}
    },
    async reset(){
      if(!canRepair() || repairing)return {changed:false,message:'Сначала завершите звонок.'};
      repairing=true;
      try{await session.setProxy({mode:'system'});proxyOverride=false;app.configureHostResolver({enableBuiltInResolver:process.platform==='darwin',secureDnsMode:'automatic',secureDnsServers:[]});dnsOverride=false;await session.clearHostResolverCache();await session.closeAllConnections();clear();return {changed:true};}
      finally{repairing=false;}
    }
  };
}
module.exports={createNetworkMonitor};
