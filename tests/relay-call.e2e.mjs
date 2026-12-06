import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,copyFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {build} from 'esbuild';
import {_electron} from 'playwright-core';

// Requires a real local workerd relay (or SOZVON_VOICE_RELAY_URL pointing at deployment).
const relayUrl=process.env.SOZVON_VOICE_RELAY_URL || 'ws://127.0.0.1:9020';
const fixture=path.resolve('test-results/relay-audio');await mkdir(fixture,{recursive:true});
await build({entryPoints:['src/relay-voice.js'],bundle:true,format:'esm',outfile:path.join(fixture,'relay.js'),define:{__CONFIG__:JSON.stringify({voiceRelayUrl:relayUrl})}});
await copyFile('src/relay-audio-worklet.js',path.join(fixture,'relay-audio-worklet.js'));
await writeFile(path.join(fixture,'index.html'),'<!doctype html><meta charset="utf-8"><title>Relay audio test</title><script type="module">import {RelayVoiceSession} from "./relay.js";window.errors=[];window.session=new RelayVoiceSession({onChange:s=>window.snapshot=s,onError:e=>window.errors.push(e)});</script>');
const server=createServer(async(req,res)=>{
  try {const file=req.url==='/'?'index.html':req.url.slice(1);if(!['index.html','relay.js','relay-audio-worklet.js'].includes(file)){res.writeHead(404).end();return;}res.setHeader('content-type',file.endsWith('.js')?'application/javascript':'text/html');res.end(await readFile(path.join(fixture,file)));}catch{res.writeHead(500).end();}
});
await new Promise(resolve=>server.listen(9062,'127.0.0.1',resolve));
let browser;
try {
  browser=await _electron.launch({args:['--no-sandbox','tests/electron-harness.cjs'],env:{...process.env,SOZVON_TEST_URL:'http://127.0.0.1:9062'}});
  const alice=await browser.firstWindow(),bob=browser.windows().find(page=>page!==alice) || await browser.waitForEvent('window');
  const pageErrors=[];for(const page of [alice,bob]){page.on('pageerror',error=>pageErrors.push(error.message));page.on('console',message=>{if(message.type()==='error')console.log('Renderer:',message.text());});await page.waitForFunction(()=>window.session);}
  await alice.evaluate(()=>session.start({mode:'create',name:'Алиса'}));
  const code=await alice.evaluate(()=>session.code);
  await bob.evaluate(code=>session.start({mode:'join',name:'Борис',code}),code);
  for(const page of [alice,bob])await page.waitForFunction(async()=>{const stats=await session.diagnostics();return stats.nonzeroSamples>1000 && stats.decodedFrames>20;},{},{timeout:20000});
  const results=[];
  for(const page of [alice,bob]){
    const output=await page.evaluate(async()=>{
      const audio=[...session.audio.values()][0];
      const context=new AudioContext(),source=context.createMediaStreamSource(audio.srcObject),analyser=context.createAnalyser();source.connect(analyser);await context.resume();
      let peak=0;const data=new Float32Array(analyser.fftSize);
      for(let i=0;i<30;i++){analyser.getFloatTimeDomainData(data);for(const sample of data)peak=Math.max(peak,Math.abs(sample));if(peak>0.001)break;await new Promise(resolve=>setTimeout(resolve,100));}
      source.disconnect();await context.close();return {peak,paused:audio.paused,muted:audio.muted,stats:await session.diagnostics()};
    });
    assert.ok(output.peak>0.001,'decoded samples must reach the playback stream');assert.equal(output.paused,false);results.push(output);
  }
  await bob.evaluate(()=>session.setMuted(true));
  await alice.waitForFunction(()=>session.members.find(member=>member.name==='Борис')?.muted===true);
  await bob.evaluate(()=>session.switchInput(''));
  assert.equal(await bob.evaluate(()=>session.stream.getAudioTracks()[0].enabled),false);
  await bob.waitForTimeout(500);const sent=await bob.evaluate(async()=>(await session.diagnostics()).sentPackets);
  await bob.waitForTimeout(700);assert.equal(await bob.evaluate(async()=>(await session.diagnostics()).sentPackets),sent);
  await bob.evaluate(()=>session.setMuted(false));await bob.waitForFunction(async old=>(await session.diagnostics()).sentPackets>old,sent);
  await bob.evaluate(()=>session.setDeafened(true));assert.equal(await bob.evaluate(()=>[...session.audio.values()].every(audio=>audio.muted)),true);
  await bob.evaluate(()=>session.setDeafened(false));assert.equal(await bob.evaluate(()=>[...session.audio.values()].every(audio=>!audio.muted)),true);
  // A room member knows the room key. Even authenticated corrupt Opus must not
  // be able to close the host's session or interrupt the other audio direction.
  await bob.evaluate(()=>session.engine.setMuted(true));await bob.waitForFunction(()=>!session.sending);
  await bob.evaluate(()=>session.sendFrames([{timestamp:1000000000,data:new Uint8Array([0xff])}]));
  await alice.waitForFunction(async()=>(await session.diagnostics()).decoderErrors===1);
  assert.equal(await alice.evaluate(()=>session.state),'joined');
  const beforeCorrupt=await bob.evaluate(async()=>(await session.diagnostics()).decodedFrames);
  await bob.waitForFunction(async before=>(await session.diagnostics()).decodedFrames>before,beforeCorrupt);
  await bob.evaluate(()=>session.leave());await alice.waitForFunction(()=>session.members.length===1);
  await bob.evaluate(code=>session.start({mode:'join',name:'Борис',code}),code);
  const beforeRecovery=await alice.evaluate(async()=>(await session.diagnostics()).nonzeroSamples);
  await alice.waitForFunction(async before=>(await session.diagnostics()).nonzeroSamples>before+1000,beforeRecovery);
  const oldTracks=await alice.evaluate(()=>{window.previousTracks=session.stream.getTracks();session.leave();return previousTracks.every(track=>track.readyState==='ended');});assert.equal(oldTracks,true);
  await bob.waitForFunction(()=>session.state==='idle' && errors.some(error=>error.includes('Создатель')));
  assert.equal(await alice.locator('audio').count(),0);assert.equal(await bob.locator('audio').count(),0);
  const missing=await bob.evaluate(async()=>{try{await session.start({mode:'join',code:'f'.repeat(32),name:'Борис'});return '';}catch(error){return error.message;}});assert.match(missing,/не найдена/);
  assert.deepEqual(pageErrors,[]);
  console.log(JSON.stringify({relayUrl,results},null,2));
  console.log('PASS: both clients encoded, encrypted, relayed, decrypted, decoded and played nonzero audio; mute survives microphone switching; deafen, corrupt-peer isolation/rejoin, cleanup and missing-room errors work.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
