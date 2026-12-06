// Own encrypted voice relay. No media decryption, recordings or request logs.
const MAX_PEERS=8, MAX_PENDING=16, HELLO_TIMEOUT=10000;
const identity=/^[a-f0-9]{32}$/;
const jsonHeaders={'content-type':'application/json','cache-control':'no-store','access-control-allow-origin':'*'};

export class VoiceRoom {
  constructor(ctx,env) {
    this.ctx=ctx;
    if(typeof WebSocketRequestResponsePair!=='undefined')ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  }
  info(ws){return ws.deserializeAttachment() || {};}
  peers(){return this.ctx.getWebSockets().filter(ws=>ws.readyState===1 && this.info(ws).ready);}
  roster(){return this.peers().map(ws=>this.info(ws)).sort((a,b)=>Number(b.host)-Number(a.host)).map(p=>({id:p.id,name:p.name,muted:p.muted,connected:true}));}
  host(){return this.peers().find(ws=>this.info(ws).host);}
  send(ws,message){try{ws.send(typeof message==='string' || message instanceof ArrayBuffer?message:JSON.stringify(message));return true;}catch{return false;}}
  broadcast(){
    const host=this.host();if(!host)return;
    const message={type:'roster',hostId:this.info(host).id,members:this.roster()};
    for(const ws of this.peers())this.send(ws,message);
  }
  remove(ws,error) {
    const p=this.info(ws);ws.serializeAttachment({});
    if(error)this.send(ws,{type:'error',code:error});
    try{ws.close(error?1008:1000,error || 'Room closed');}catch{}
    if(!p.ready)return;
    if(p.host){
      for(const peer of this.peers()){
        peer.serializeAttachment({});this.send(peer,{type:'closed'});
        try{peer.close(1000,'Host left');}catch{}
      }
    }else this.broadcast();
  }
  takeToken(p,kind,rate,capacity) {
    const now=Date.now();
    const tokens=Math.min(capacity,(p[kind+'Tokens'] ?? capacity)+Math.max(0,now-(p[kind+'At'] ?? now))*rate/1000);
    p[kind+'At']=now;p[kind+'Tokens']=tokens-1;
    return tokens>=1;
  }
  async fetch(request) {
    if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')return new Response('WebSocket required',{status:426});
    if(this.ctx.getWebSockets().filter(ws=>ws.readyState===1).length>=MAX_PENDING)return new Response('Room busy',{status:429});
    const pair=new WebSocketPair(),client=pair[0],server=pair[1];
    this.ctx.acceptWebSocket(server);
    const pendingUntil=Date.now()+HELLO_TIMEOUT;
    server.serializeAttachment({pendingUntil});
    const alarm=await this.ctx.storage.getAlarm();
    if(!alarm || alarm>pendingUntil)await this.ctx.storage.setAlarm(pendingUntil);
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(ws,message) {
    if(ws.readyState!==1)return;
    const p=this.info(ws);
    if(!p.ready && (!p.pendingUntil || p.pendingUntil<Date.now())){this.remove(ws,'INVALID_MESSAGE');return;}
    if(message instanceof ArrayBuffer){
      if(!p.ready || message.byteLength<45 || message.byteLength>8192){this.remove(ws,'INVALID_MESSAGE');return;}
      const bytes=new Uint8Array(message);
      const source=Array.from(bytes.subarray(1,17),n=>n.toString(16).padStart(2,'0')).join('');
      if(bytes[0]!==1 || source!==p.id){this.remove(ws,'INVALID_MESSAGE');return;}
      if(!this.takeToken(p,'media',8,16)){this.remove(ws,'RATE_LIMITED');return;}
      ws.serializeAttachment(p);
      // Muted senders cannot inject audio. Silence need not be forwarded.
      if(!p.muted)for(const peer of this.peers())if(peer!==ws)this.send(peer,message);
      return;
    }
    if(typeof message!=='string' || message.length>1024){this.remove(ws,'INVALID_MESSAGE');return;}
    if(message==='ping'){this.send(ws,'pong');return;}
    let data;try{data=JSON.parse(message);}catch{this.remove(ws,'INVALID_MESSAGE');return;}
    if(!data || typeof data!=='object' || Array.isArray(data)){this.remove(ws,'INVALID_MESSAGE');return;}
    if(!p.ready){
      if(data.type!=='hello' || data.v!==1 || typeof data.id!=='string' || !identity.test(data.id) || typeof data.name!=='string' || !data.name.trim() || data.name.trim().length>24 || /[\u0000-\u001f\u007f]/.test(data.name) || typeof data.host!=='boolean'){
        this.remove(ws,'INVALID_MESSAGE');return;
      }
      const host=this.host();
      if(data.host && host){this.remove(ws,'ROOM_EXISTS');return;}
      if(!data.host && !host){this.remove(ws,'ROOM_NOT_FOUND');return;}
      if(this.peers().some(peer=>this.info(peer).id===data.id)){this.remove(ws,'INVALID_MESSAGE');return;}
      if(this.peers().length>=MAX_PEERS){this.remove(ws,'ROOM_FULL');return;}
      ws.serializeAttachment({ready:true,id:data.id,name:data.name.trim(),host:data.host,muted:false});
      this.send(ws,{type:'welcome',selfId:data.id,hostId:data.host?data.id:this.info(host).id,members:this.roster()});
      this.broadcast();return;
    }
    if(!this.takeToken(p,'control',2,8)){this.remove(ws,'RATE_LIMITED');return;}
    ws.serializeAttachment(p);
    if(data.type==='leave'){this.remove(ws);return;}
    if(data.type==='status' && typeof data.muted==='boolean'){
      if(p.muted!==data.muted){p.muted=data.muted;ws.serializeAttachment(p);this.broadcast();}
      return;
    }
    this.remove(ws,'INVALID_MESSAGE');
  }
  webSocketClose(ws){this.remove(ws);}
  webSocketError(ws){this.remove(ws);}
  async alarm(){
    let next=Infinity;
    for(const ws of this.ctx.getWebSockets()){
      if(ws.readyState!==1)continue;
      const p=this.info(ws);if(p.ready)continue;
      if(!p.pendingUntil || p.pendingUntil<=Date.now())this.remove(ws,'INVALID_MESSAGE');
      else next=Math.min(next,p.pendingUntil);
    }
    if(Number.isFinite(next))await this.ctx.storage.setAlarm(next);
  }
}

export default {
  async fetch(request,env) {
    if(request.method!=='GET')return new Response('Method not allowed',{status:405});
    const url=new URL(request.url);
    if(url.pathname==='/health')return Response.json({ok:true,service:'prosto-sozvon-voice',protocol:1},{headers:jsonHeaders});
    if(url.pathname==='/')return new Response('Просто созвон — защищённый сервер голосовых комнат. Звонки не записываются.',{headers:{'content-type':'text/plain; charset=utf-8'}});
    const match=/^\/rooms\/([a-f0-9]{64})$/.exec(url.pathname);
    if(!match)return new Response('Not found',{status:404});
    if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')return new Response('WebSocket required',{status:426});
    const id=env.VOICE_ROOMS.idFromName(match[1]);
    return env.VOICE_ROOMS.get(id).fetch(request);
  }
};
