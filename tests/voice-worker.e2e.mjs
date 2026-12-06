import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {WebSocket} from 'ws';

const origin=process.env.SOZVON_VOICE_ORIGIN || 'http://127.0.0.1:9020';
const health=await fetch(origin+'/health');assert.equal(health.status,200);assert.equal((await health.json()).protocol,1);
const room=randomBytes(32).toString('hex');
const connections=[];
async function connect(){
  const ws=new WebSocket(origin.replace(/^http/,'ws')+'/rooms/'+room);
  const queue=[];const waiters=[];
  ws.on('message',(data,binary)=>{
    const message=binary?new Uint8Array(data):JSON.parse(data.toString());
    const index=waiters.findIndex(w=>w.check(message));
    if(index>=0){const waiter=waiters.splice(index,1)[0];clearTimeout(waiter.timer);waiter.resolve(message);}else queue.push(message);
  });
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('WebSocket open timed out')),10000);ws.once('open',()=>{clearTimeout(timer);resolve();});ws.once('error',reject);});
  const next=check=>{const index=queue.findIndex(check);if(index>=0)return Promise.resolve(queue.splice(index,1)[0]);return new Promise((resolve,reject)=>{const waiter={check,resolve};waiter.timer=setTimeout(()=>{const i=waiters.indexOf(waiter);if(i>=0)waiters.splice(i,1);reject(new Error('Relay response timed out'));},10000);waiters.push(waiter);});};
  const id=randomBytes(16).toString('hex');connections.push(ws);
  return {ws,id,next,hello:host=>ws.send(JSON.stringify({type:'hello',v:1,id,name:host?'Host':'Guest',host}))};
}
try{
  const orphan=await connect();orphan.hello(false);assert.equal((await orphan.next(m=>m.type==='error')).code,'ROOM_NOT_FOUND');
  const host=await connect();host.hello(true);await host.next(m=>m.type==='welcome');
  // Let the pending-hello alarm expire while the accepted host stays idle.
  // A later guest must still find the room after hibernation can occur.
  if(process.env.SOZVON_IDLE_TEST==='1')await new Promise(resolve=>setTimeout(resolve,13000));
  const guest=await connect();guest.hello(false);assert.equal((await guest.next(m=>m.type==='welcome')).members.length,2);
  const packet=new Uint8Array(100);packet[0]=1;packet.set(Buffer.from(host.id,'hex'),1);packet.set(randomBytes(83),17);
  host.ws.send(packet);assert.deepEqual(await guest.next(m=>m instanceof Uint8Array),packet);
  guest.ws.send(JSON.stringify({type:'status',muted:true}));
  const roster=await host.next(m=>m.type==='roster' && m.members.some(p=>p.id===guest.id && p.muted));assert.equal(roster.members.length,2);
  host.ws.close();await guest.next(m=>m.type==='closed');
  console.log('PASS: real Worker runtime created room, relayed opaque binary, updated mute and closed room on host departure.');
}finally{for(const ws of connections)ws.terminate();}
