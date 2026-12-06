const retryable=new Set(['network','server-error','socket-error','socket-closed','disconnected']);
const networkError=()=>Object.assign(new Error('Сервер соединений не ответил.'),{type:'network'});

export async function connectSignaling({createId,createPeer,endpoints,signal,timeout=10000,onAttempt=()=>{}}) {
  for(let index=0;index<endpoints.length;index++) {
    signal.throwIfAborted();
    onAttempt(index);
    try {
      return await new Promise((resolve,reject)=>{
        // A lost OPEN may leave the previous ID registered upstream. Invitations
        // are published only after success, so a fresh ID avoids that stale slot.
        const peer=createPeer(createId(index),endpoints[index]);
        let settled=false;
        const cleanup=()=>{
          clearTimeout(timer);signal.removeEventListener('abort',aborted);
          peer.off('open',opened);peer.off('error',failed);peer.off('disconnected',disconnected);
        };
        const finish=(error)=>{
          if(settled)return;settled=true;cleanup();
          if(error){peer.destroy();reject(error);}else resolve(peer);
        };
        const opened=()=>finish();
        const failed=error=>finish(error);
        const disconnected=()=>finish(networkError());
        const aborted=()=>finish(signal.reason);
        const timer=setTimeout(()=>finish(networkError()),timeout);
        peer.once('open',opened);peer.on('error',failed);peer.once('disconnected',disconnected);
        signal.addEventListener('abort',aborted,{once:true});
        if(signal.aborted)aborted();
      });
    } catch(error) {
      if(signal.aborted || !retryable.has(error?.type) || index===endpoints.length-1)throw error;
    }
  }
  throw networkError();
}
