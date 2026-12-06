import {test} from 'node:test';
import assert from 'node:assert/strict';
import {iceConfiguration} from '../src/audio.js';
import {handle} from '../server/relay-worker.js';
import {probeRelay} from '../src/relay-probe.js';
const relay={urls:['turn:relay.example:80','turns:relay.example:443?transport=tcp'],username:'test-user',credential:'test-password'};

test('remote TURN settings are refreshed on each join without exposing extra fields',async()=>{
  let requests=0;const statuses=[];
  const fetchFn=async(url,options)=>{requests++;assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');return Response.json({iceServers:[{...relay,accountSecret:'private'}]});};
  const config={stun:['stun:stun.example:3478'],iceConfigUrl:'https://signal.example/ice'};
  const first=await iceConfiguration(config,{fetchFn,onStatus:s=>statuses.push(s)});
  await iceConfiguration(config,{fetchFn});
  assert.equal(requests,2);assert.deepEqual(first.iceServers,[{urls:config.stun},relay]);
  assert.equal(statuses.at(-1).code,'CONFIG_READY');assert.ok(!JSON.stringify(first).includes('private'));
});

test('unavailable or invalid remote config preserves direct calls and reports the failure',async()=>{
  for(const [response,code] of [[Response.json({error:'RELAY_NOT_CONFIGURED'},{status:503}),'CONFIG_UNAVAILABLE'],[Response.json({iceServers:[{urls:'https://evil.example',credential:'secret'}]}),'CONFIG_INVALID']]){
    let status;const rtc=await iceConfiguration({iceConfigUrl:'https://signal.example/ice',stun:['stun:stun.example:3478']},{fetchFn:async()=>response,onStatus:s=>status=s});
    assert.deepEqual(rtc.iceServers,[{urls:['stun:stun.example:3478']}]);assert.equal(status.code,code);
  }
});

test('remote config has a deadline and cancellation aborts the request',async()=>{
  let aborted=false;
  const fetchFn=(_url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(signal.reason);},{once:true}));
  let status;await iceConfiguration({iceConfigUrl:'https://signal.example/ice'},{fetchFn,timeout:10,onStatus:s=>status=s});
  assert.equal(aborted,true);assert.equal(status.code,'CONFIG_TIMEOUT');
  const controller=new AbortController();const pending=iceConfiguration({iceConfigUrl:'https://signal.example/ice'},{fetchFn,signal:controller.signal});controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
});

test('public ICE endpoint fails honestly when unset and never exposes environment extras',async()=>{
  const request=new Request('https://signal.example/ice');
  const unset=await handle(request,()=>assert.fail('no upstream request'),{});
  assert.equal(unset.status,503);assert.equal((await unset.json()).error,'RELAY_NOT_CONFIGURED');
  const response=await handle(request,()=>assert.fail('no upstream request'),{TURN_ICE_SERVERS:JSON.stringify([{...relay,apiKey:'private'}]),ACCOUNT_SECRET:'private'});
  assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),'*');assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{iceServers:[relay]});
});

test('relay diagnostics require an actual relay candidate and close the probe',async()=>{
  for(const candidateType of ['host','relay']) {
    let closed=false;
    const createConnection=options=>{
      assert.equal(options.iceTransportPolicy,'relay');
      return {createDataChannel(){},async createOffer(){return {};},async setLocalDescription(){this.onicecandidate({candidate:{type:candidateType,address:'private',usernameFragment:'secret'}});this.onicecandidate?.({candidate:null});},close(){closed=true;}};
    };
    const result=await probeRelay({iceServers:[relay]},{createConnection,timeout:20});
    assert.equal(result.ok,candidateType==='relay');assert.equal(closed,true);
    assert.ok(!JSON.stringify(result).includes('secret'));assert.ok(!JSON.stringify(result).includes('private'));
  }
});

test('cancelling relay diagnostics closes the connection without waiting for ICE',async()=>{
  let closed=false;let ready;const started=new Promise(resolve=>ready=resolve);const controller=new AbortController();
  const createConnection=()=>({createDataChannel(){},async createOffer(){return {};},async setLocalDescription(){ready();},close(){closed=true;}});
  const pending=probeRelay({iceServers:[relay]},{createConnection,signal:controller.signal});await started;controller.abort();
  assert.equal((await pending).code,'CANCELLED');assert.equal(closed,true);
});
