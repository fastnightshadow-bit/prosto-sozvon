import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
assert.ok(existsSync(new URL('../src/index.html',import.meta.url)), 'Application UI is not implemented yet');
const {_electron}=await import('playwright-core');
const {PeerServer}=await import('peer');
const {build}=await import('../scripts/build.mjs');
const {createServer}=await import('node:http');
const {readFile}=await import('node:fs/promises');
const path=await import('node:path');
const {pathToFileURL}=await import('node:url');
const {WebSocket,WebSocketServer}=await import('ws');
const root=path.resolve('test-results/app');
let signalServer;
const signal=PeerServer({port:9011,host:'127.0.0.1',path:'/peer'},server=>signalServer=server);
signal.on('message',(client,message)=>console.log('SIGNAL',message.type));
const config=process.env.SOZVON_PUBLIC_TEST?JSON.parse(await readFile('config.json','utf8')):{signaling:{host:'127.0.0.1',port:9011,path:'/peer',secure:false},stun:[],openRelay:false,iceServers:[]};
const relayOnly=Boolean(process.env.SOZVON_RELAY_TEST || process.env.SOZVON_TLS_TEST);
if(relayOnly)config.iceTransportPolicy='relay';
let fallbackServer;
if(process.env.SOZVON_FALLBACK_TEST && !process.env.SOZVON_PUBLIC_TEST){
  fallbackServer=new WebSocketServer({host:'127.0.0.1',port:9013});
  fallbackServer.on('connection',(client,request)=>{
    const upstream=new WebSocket('ws://127.0.0.1:9011'+request.url);const queue=[];
    client.on('message',data=>{if(upstream.readyState===WebSocket.OPEN)upstream.send(data.toString());else queue.push(data.toString());});
    upstream.on('open',()=>queue.splice(0).forEach(data=>upstream.send(data)));
    upstream.on('message',data=>{if(client.readyState===WebSocket.OPEN)client.send(data.toString());});
    upstream.on('error',()=>client.close());upstream.on('close',()=>client.close());client.on('close',()=>upstream.close());
  });
  config.signalingFallbacks=[{host:'127.0.0.1',port:9013,path:'/peer',secure:false}];
}
if(process.env.SOZVON_TEST_RELAY_PORT)config.signalingFallbacks=[{host:'127.0.0.1',port:Number(process.env.SOZVON_TEST_RELAY_PORT),path:'/',secure:false}];
await build({outdir:root,config});
const server=createServer(async(req,res)=>{
  try {
    const file=req.url==='/'?'index.html':req.url.slice(1).split('?')[0];
    if(file.includes('..')){res.writeHead(400).end();return;}
    res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');
    res.end(await readFile(path.join(root,file)));
  } catch {res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(9012,'127.0.0.1',resolve));
const browser=await _electron.launch({args:['--no-sandbox','tests/electron-harness.cjs'],env:{...process.env,DISPLAY:process.env.DISPLAY || ':0',XDG_CACHE_HOME:'/tmp/sozvon-test-cache',XDG_CONFIG_HOME:'/tmp/sozvon-test-config'}});
let alice,bob;
try {
  alice=await browser.firstWindow(); bob=browser.windows().find(p=>p!==alice) || await browser.waitForEvent('window');
  for(const page of [alice,bob])page.setDefaultTimeout(60000);
  if(process.env.SOZVON_TLS_TEST)for(const page of [alice,bob])await page.route(config.iceConfigUrl,async route=>{
    const response=await route.fetch();const payload=await response.json();
    payload.iceServers=payload.iceServers.flatMap(server=>{
      const urls=(Array.isArray(server.urls)?server.urls:[server.urls]).filter(url=>url.startsWith('turns:'));
      return urls.length?[{...server,urls}]:[];
    });
    assert.ok(payload.iceServers.length,'production config must provide TURN over TLS');
    await route.fulfill({response,json:payload});
  });
  let blockedConnections=0;
  if(process.env.SOZVON_FALLBACK_TEST)for(const page of process.env.SOZVON_FALLBACK_HOST?[alice,bob]:[bob])await page.routeWebSocket(process.env.SOZVON_PUBLIC_TEST?'wss://0.peerjs.com/**':'ws://127.0.0.1:9011/**',ws=>{blockedConnections++;ws.close();});
  const errors=[];
  for(const p of [alice,bob])await p.addInitScript(()=>{const Native=window.RTCPeerConnection;window.__rtc=[];window.RTCPeerConnection=class extends Native {constructor(...args){super(...args);window.__rtc.push(this);}};});
  if(process.env.SOZVON_SLOW_ICE_TEST)for(const p of [alice,bob])await p.addInitScript(()=>{
    const native=RTCPeerConnection.prototype.addIceCandidate;
    RTCPeerConnection.prototype.addIceCandidate=async function(candidate){await new Promise(r=>setTimeout(r,14000));if(this.signalingState!=='closed')return native.call(this,candidate);};
  });
  for(const p of [alice,bob]) {p.on('pageerror',error=>{errors.push(error.message);console.log('PAGE ERROR',error.message);});p.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text());});}
  const appUrl=process.env.SOZVON_FILE_TEST?pathToFileURL(path.join(root,'index.html')).href:'http://127.0.0.1:9012';
  await Promise.all([alice.goto(appUrl),bob.goto(appUrl)]);
  console.log('Clients loaded; public services: '+Boolean(process.env.SOZVON_PUBLIC_TEST));
  await alice.getByLabel('Ваше имя').fill('Алиса');
  await alice.getByRole('button',{name:'Создать комнату',exact:true}).click();
  await alice.locator('[data-room-code]').waitFor();
  const code=await alice.locator('[data-room-code]').getAttribute('data-room-code');
  console.log('Host created room');
  await bob.getByLabel('Ваше имя').fill('Борис');
  await bob.getByLabel('Код комнаты').fill('wrong');
  await bob.getByRole('button',{name:'Присоединиться',exact:true}).click();
  await bob.getByRole('alert').filter({hasText:'32'}).waitFor();
  await bob.getByLabel('Код комнаты').fill(code);
  const joinStarted=Date.now();
  await bob.getByRole('button',{name:'Присоединиться',exact:true}).click();
  await bob.locator('[data-room-code]').waitFor();
  if(process.env.SOZVON_SLOW_ICE_TEST)assert.ok(Date.now()-joinStarted>=13000,'test must really delay the room handshake beyond the old ten-second deadline');
  console.log('Guest joined room');
  await alice.locator('[data-peer-state="connected"]').waitFor({timeout:50000});
  await bob.locator('[data-peer-state="connected"]').waitFor({timeout:50000});
  // Public diagnostic surface exposes WebRTC stats to the UI, not test-only globals.
  await alice.getByRole('button',{name:'Состояние соединения'}).click();
  await alice.locator('[data-received-packets]').filter({hasText:/[1-9]/}).waitFor({timeout:20000});
  await alice.getByRole('button',{name:'Закрыть',exact:true}).click();
  await bob.getByRole('button',{name:'Состояние соединения'}).click();
  await bob.locator('[data-received-packets]').filter({hasText:/[1-9]/}).waitFor({timeout:20000});
  await bob.getByRole('button',{name:'Закрыть',exact:true}).click();
  if(relayOnly)for(const page of [alice,bob]){
    const types=await page.evaluate(async()=>{
      const routes=[];
      for(const pc of window.__rtc){if(pc.connectionState!=='connected')continue;const stats=await pc.getStats();stats.forEach(r=>{if(r.type==='transport' && r.selectedCandidatePairId){const pair=stats.get(r.selectedCandidatePairId);routes.push(stats.get(pair.localCandidateId)?.candidateType);}});}
      return routes;
    });
    assert.ok(types.length>=2,'both room data and audio must connect');
    assert.ok(types.every(type=>type==='relay'),'relay-only test must not pass via same-machine host candidates');
  }
  await bob.getByRole('button',{name:'Выключить микрофон',exact:true}).click();
  await alice.locator('[data-participant-name="Борис"][data-muted="true"]').waitFor();
  await bob.getByRole('button',{name:'Включить микрофон',exact:true}).click();
  await alice.locator('[data-participant-name="Борис"][data-muted="false"]').waitFor();
  await bob.getByRole('button',{name:'Выключить звук',exact:true}).click();
  assert.equal(await bob.locator('audio').evaluateAll(nodes=>nodes.length>0 && nodes.every(n=>n.muted)),true);
  await alice.screenshot({path:'test-results/room.png'});
  await alice.getByRole('button',{name:'Выйти из комнаты',exact:true}).click();
  await bob.getByRole('alert').filter({hasText:'Создатель'}).waitFor({timeout:20000});
  await bob.getByRole('button',{name:'Создать комнату',exact:true}).waitFor();
  await bob.getByLabel('Код комнаты').fill('f'.repeat(32));
  await bob.getByRole('button',{name:'Присоединиться',exact:true}).click();
  await bob.getByRole('alert').filter({hasText:'не найдена'}).waitFor({timeout:process.env.SOZVON_FALLBACK_TEST?25000:10000});
  await bob.evaluate(()=>localStorage.setItem('sozvon-preferences',JSON.stringify({name:'Борис',inputId:'unplugged-device'})));
  await bob.reload();await bob.getByRole('button',{name:'Настройки звука',exact:true}).first().click();
  await bob.locator('#input-device option:checked').filter({hasText:'недоступно'}).waitFor({state:'attached'});
  assert.match(await bob.locator('#input-device').evaluate(s=>s.selectedOptions[0].textContent),/недоступно/);
  await bob.locator('#input-device').selectOption('');await bob.getByRole('button',{name:'Закрыть',exact:true}).click();
  await bob.screenshot({path:'test-results/home.png'});
  assert.deepEqual(errors,[]);
  if(process.env.SOZVON_FALLBACK_TEST)assert.ok(blockedConnections>0,'The guest must encounter a blocked primary connection');
  console.log('PASS: two real clients joined; inbound audio RTP received on both; mute/deafen worked; host departure closed the room; missing rooms fail promptly; unplugged microphone can be reset. Relay-only: '+relayOnly+'; TLS-only: '+Boolean(process.env.SOZVON_TLS_TEST));
} catch(error) {
  if(alice){console.log('ALICE',await alice.locator('body').innerText());await alice.screenshot({path:'test-results/failure.png'});}
  if(bob)console.log('BOB',await bob.locator('body').innerText());
  for(const p of [alice,bob])if(p)console.log('RTC',await p.evaluate(()=>window.__rtc.map(pc=>({ice:pc.iceConnectionState,state:pc.connectionState,local:!!pc.localDescription,remote:!!pc.remoteDescription}))));
  throw error;
} finally {
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
  signalServer?.closeAllConnections();signalServer?.close();
  fallbackServer?.clients.forEach(client=>client.terminate());fallbackServer?.close();
  setTimeout(()=>process.exit(process.exitCode || 0),100);
}
