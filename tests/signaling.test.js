import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {connectSignaling} from '../src/signaling.js';
function setup() {
  const peers=[];
  const createPeer=(id,options)=>{
    const peer=new EventEmitter();peer.id=id;peer.options=options;
    peer.destroy=()=>{peer.destroyed=true;peer.emit('disconnected');};peers.push(peer);return peer;
  };
  const controller=new AbortController();
  const connect=()=>connectSignaling({createId:attempt=>'client-'+attempt,createPeer,endpoints:[{host:'primary'},{host:'fallback'}],signal:controller.signal,timeout:100});
  return {peers,controller,connect};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('network failure destroys the failed peer and uses a fresh ID, avoiding a stale registration',async()=>{
  const {peers,connect}=setup();const pending=connect();
  peers[0].emit('error',{type:'network'});await tick();
  assert.equal(peers[0].destroyed,true);assert.notEqual(peers[1].id,peers[0].id);
  assert.equal(peers[1].options.host,'fallback');peers[1].emit('open');
  assert.equal(await pending,peers[1]);assert.equal(peers[1].destroyed,undefined);
});
test('a timeout uses the fallback; cancelled attempts never retry',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {peers,connect,controller}=setup();const pending=connect();
  const rejected=assert.rejects(pending,{name:'AbortError'});
  t.mock.timers.tick(101);await tick();assert.equal(peers.length,2);
  controller.abort();await rejected;
  assert.equal(peers.every(p=>p.destroyed),true);t.mock.timers.tick(1000);assert.equal(peers.length,2);
});
test('an occupied ID is not retried through another path',async()=>{
  const {peers,connect}=setup();const pending=connect();
  const rejected=assert.rejects(pending,e=>e.type==='unavailable-id');
  peers[0].emit('error',{type:'unavailable-id'});await rejected;
  assert.equal(peers.length,1);assert.equal(peers[0].destroyed,true);
});
test('the final network failure cleans up and reports a failure',async()=>{
  const {peers,connect}=setup();const pending=connect();
  const rejected=assert.rejects(pending,e=>e.type==='network');
  peers[0].emit('error',{type:'network'});await tick();peers[1].emit('error',{type:'network'});await rejected;
  assert.equal(peers.every(p=>p.destroyed),true);
});
