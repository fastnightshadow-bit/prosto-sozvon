import {test} from 'node:test';
import assert from 'node:assert/strict';
import {probeEndpoint,networkAdvice,makeNetworkReport} from '../src/network.js';
import {createNetworkMonitor} from '../electron/network.cjs';
test('a WebSocket upgrade alone does not mean PeerJS is ready',async()=>{
  let socket;const pending=probeEndpoint({host:'signal.example'},{timeout:200,createSocket:()=>socket={close(){this.closed=true;}}});
  socket.onopen?.();socket.onmessage({data:JSON.stringify({type:'ERROR',payload:{msg:'not ready'}})});
  const result=await pending;assert.equal(result.ok,false);assert.equal(socket.closed,true);
});
test('only PeerJS OPEN succeeds; cancelling a probe closes the socket',async()=>{
  let socket;const factory=()=>socket={close(){this.closed=true;}};
  const pending=probeEndpoint({host:'signal.example'},{createSocket:factory});
  socket.onmessage({data:'{"type":"OPEN"}'});assert.equal((await pending).ok,true);assert.equal(socket.closed,true);
  const controller=new AbortController();const cancelled=probeEndpoint({host:'signal.example'},{createSocket:factory,signal:controller.signal});
  controller.abort();assert.equal((await cancelled).code,'CANCELLED');assert.equal(socket.closed,true);
});
test('report excludes names, rooms, URLs with tokens, and raw error messages',()=>{
  const report=makeNetworkReport({version:'0.1.3',results:[{host:'signal.example',ok:false,code:'TIMEOUT',token:'secret'}],native:{events:[{host:'signal.example',code:'net::ERR_NAME_NOT_RESOLVED',url:'https://site?token=secret'}]},relay:{code:'RELAY_TIMEOUT',username:'private-name',credential:'secret',errors:[{code:701,url:'turn:private-room',text:'secret'}]},name:'private-name',room:'private-room'});
  assert.match(report,/Relay: RELAY_TIMEOUT/);assert.match(report,/TURN error: 701/);
  assert.match(report,/ERR_NAME_NOT_RESOLVED/);assert.doesNotMatch(report,/secret|private-name|private-room|https:/);
  assert.match(networkAdvice('net::ERR_NAME_NOT_RESOLVED'),/адрес/);
});
test('native diagnostics only record approved hosts and repairs require recent evidence and no call',async()=>{
  let observer,configured=0,proxy=0,busy=false;
  const session={webRequest:{onErrorOccurred(_filter,fn){observer=fn;}},clearHostResolverCache:async()=>{},setProxy:async()=>{proxy++;},closeAllConnections:async()=>{}};
  const monitor=createNetworkMonitor({session,app:{configureHostResolver(){configured++;}},hosts:['signal.example'],canRepair:()=>!busy});
  observer({url:'wss://unrelated.example/?secret=1',error:'net::ERR_NAME_NOT_RESOLVED'});
  assert.deepEqual(monitor.snapshot().events,[]);assert.equal((await monitor.repair()).changed,false);
  observer({url:'wss://signal.example/?token=secret',error:'net::ERR_NAME_NOT_RESOLVED'});
  busy=true;assert.equal((await monitor.repair()).changed,false);assert.equal(configured,0);
  busy=false;assert.equal((await monitor.repair()).changed,true);assert.equal(configured,1);assert.equal(proxy,0);
  assert.doesNotMatch(JSON.stringify(monitor.snapshot()),/secret|token/);
  monitor.clear();assert.equal((await monitor.repair()).changed,false);
});
test('diagnostic detail survives one minute; stale errors cannot change network settings',async()=>{
  let time=0;
  const monitor=createNetworkMonitor({session:{webRequest:{onErrorOccurred(){}},fetch:async()=>{throw new Error('net::ERR_NAME_NOT_RESOLVED at private-url');}},app:{},hosts:['signal.example'],canRepair:()=>true,now:()=>time});
  await monitor.diagnose();time=61000;
  assert.equal(monitor.snapshot().events[0].code,'net::ERR_NAME_NOT_RESOLVED');
  assert.equal((await monitor.repair()).changed,false);
});
