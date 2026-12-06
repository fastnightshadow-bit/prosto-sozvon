import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {_electron} from 'playwright-core';
import {PeerServer} from 'peer';
import {build} from '../scripts/build.mjs';

const root=path.resolve('test-results/ui-app');
await mkdir('test-results',{recursive:true});
await build({outdir:root,config:process.env.SOZVON_VOICE_RELAY_URL?{voiceRelayUrl:process.env.SOZVON_VOICE_RELAY_URL}:{signaling:{host:'127.0.0.1',port:9017,path:'/peer',secure:false},stun:[],openRelay:false,iceServers:[]}});
let signalServer;
PeerServer({port:9017,host:'127.0.0.1',path:'/peer'},server=>signalServer=server);
const server=createServer(async(req,res)=>{
  try{
    const file=req.url==='/'?'index.html':req.url.slice(1).split('?')[0];
    if(file.includes('..'))return res.writeHead(400).end();
    res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html');
    res.end(await readFile(path.join(root,file)));
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(9018,'127.0.0.1',resolve));
let app;
try{
  app=await _electron.launch({args:['--no-sandbox','tests/electron-harness.cjs'],env:{...process.env,SOZVON_TEST_CLIENTS:'4',SOZVON_TEST_URL:'http://127.0.0.1:9018'}});
  const alice=await app.firstWindow(),bob=app.windows().find(page=>page!==alice)||await app.waitForEvent('window');
  const errors=[];
  for(const page of [alice,bob]){
    page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(20000);
    await (await app.browserWindow(page)).evaluate(window=>window.setContentSize(1280,720));
    await page.goto('http://127.0.0.1:9018');
  }
  await alice.getByLabel('Ваше имя',{exact:true}).fill('Илья');
  await alice.screenshot({path:'test-results/callo-lobby-1280.png'});
  assert.equal(await alice.evaluate(()=>document.documentElement.scrollHeight>innerHeight),false,'desktop lobby should fit its window');
  await alice.locator('#open-contacts').click();
  await alice.locator('#contact-name').fill('Кирилл');
  await alice.locator('#contact-code').fill('bad-code');
  await alice.locator('#contact-form button').click();
  await alice.locator('#contact-status').filter({hasText:'32'}).waitFor();
  await alice.locator('#contact-code').fill('a'.repeat(32));
  await alice.locator('#contact-form button').click();
  assert.equal(await alice.locator('.contact-row').count(),1);
  await alice.locator('#contacts-dialog .close-dialog').click();
  await alice.reload();
  await alice.locator('#open-contacts').click();
  assert.equal(await alice.locator('.contact-row').count(),1,'saved contact survives reload');
  await alice.getByRole('button',{name:'Удалить контакт Кирилл'}).click();
  assert.equal(await alice.locator('.contact-row').count(),0);
  await alice.locator('#contacts-dialog .close-dialog').click();
  await alice.locator('#open-settings').click();
  await alice.locator('[data-avatar="cat"]').click();
  assert.equal(await alice.locator('[data-avatar="cat"]').getAttribute('aria-pressed'),'true');
  await alice.locator('[data-avatar="statue"]').click();
  await alice.screenshot({path:'test-results/callo-settings.png'});
  await alice.locator('#settings-dialog .close-dialog').click();
  await alice.locator('#test-mic').click();
  await alice.locator('.mic-meter .lit').first().waitFor();
  await alice.locator('#test-mic').click();
  await alice.locator('#create-room').click();
  await alice.locator('[data-room-code]').waitFor();
  const code=await alice.locator('[data-room-code]').getAttribute('data-room-code');
  await alice.locator('#invite-friends').click();
  assert.equal((await alice.locator('#active-code').textContent()).replaceAll('-','').toLowerCase(),code);
  await alice.locator('#copy-code').click();
  await alice.locator('#toast').filter({hasText:'скопирован'}).waitFor();
  await alice.locator('#invite-dialog .close-dialog').click();
  await alice.screenshot({path:'test-results/callo-solo-1280.png'});
  await bob.getByLabel('Ваше имя',{exact:true}).fill('Кирилл');
  await bob.getByLabel('Код комнаты',{exact:true}).fill(code);
  await bob.locator('#join-room').click();
  await alice.locator('[data-peer-state="connected"]').waitFor();
  await bob.locator('[data-peer-state="connected"]').waitFor();
  await alice.locator('.participant[data-speaking="true"]').first().waitFor();
  await alice.screenshot({path:'test-results/callo-call-1280.png'});
  assert.equal(await alice.locator('#participant-count').textContent(),'2 участника');
  await alice.waitForFunction(()=>document.querySelector('#call-duration').textContent!=='00:00');
  const extra=app.windows().filter(page=>page!==alice && page!==bob);
  assert.equal(extra.length,2);
  for(const [index,page] of extra.entries()){
    page.on('pageerror',error=>errors.push(error.message));
    await page.getByLabel('Ваше имя',{exact:true}).fill(['Макс','Саша'][index]);
    await page.getByLabel('Код комнаты',{exact:true}).fill(code);
    await page.locator('#join-room').click();await page.locator('[data-room-code]').waitFor();await page.locator('#mute').click();
  }
  await alice.locator('#participant-count').filter({hasText:'4 участника'}).waitFor();
  await alice.locator('#toast').waitFor({state:'hidden'});
  await alice.waitForTimeout(600);
  await alice.locator('.participant[data-speaking="true"]').first().waitFor();
  await alice.screenshot({path:'test-results/callo-group-1280.png'});
  await bob.locator('#mute').click();
  await alice.locator('[data-participant-name="Кирилл"][data-muted="true"]').waitFor();
  await bob.locator('#mute').click();
  await (await app.browserWindow(alice)).evaluate(window=>window.setContentSize(760,640));
  await alice.screenshot({path:'test-results/callo-call-760.png'});
  assert.equal(await alice.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await alice.evaluate(()=>document.documentElement.scrollHeight>innerHeight),false);
  await alice.locator('#leave-room').click();
  if(process.env.SOZVON_VOICE_RELAY_URL){
    await alice.locator('#room-code').fill('f'.repeat(32));await alice.locator('#join-room').click();
    await alice.locator('#alert-message').filter({hasText:'Комната не найдена'}).waitFor();
    await alice.locator('#network-badge:not([data-state="checking"])').waitFor();
    assert.equal(await alice.locator('#alert').isVisible(),true,'successful server probe must not erase a room error');
    await alice.locator('#room-code').fill('');
  }
  await alice.screenshot({path:'test-results/callo-lobby-760.png'});
  assert.equal(await alice.evaluate(()=>document.documentElement.scrollHeight>innerHeight),false);
  await (await app.browserWindow(alice)).evaluate(window=>window.setContentSize(390,844));
  await alice.screenshot({path:'test-results/callo-lobby-390.png'});
  assert.equal(await alice.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  console.log('PASS: real call, speaking ring, timer, copy invite, contacts persistence/deletion, avatar choice, mic test, and 1280/760/390 layouts.');
}finally{
  await app?.close();
  await new Promise(resolve=>server.close(resolve));
  signalServer?.closeAllConnections();signalServer?.close();
  setTimeout(()=>process.exit(process.exitCode||0),100);
}
