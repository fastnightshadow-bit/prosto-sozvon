import {_electron} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve('test-results/network-app');await mkdir(root,{recursive:true});
const {version}=JSON.parse(await readFile('package.json','utf8'));
const proxyFault=process.env.SOZVON_NETWORK_FAULT==='proxy';
await writeFile(path.join(root,'package.json'),JSON.stringify({name:'sozvon-network-test',version,main:'main.cjs'}));
const fault=proxyFault?"app.commandLine.appendSwitch('proxy-server','http://127.0.0.1:9');":"app.commandLine.appendSwitch('host-resolver-rules','MAP 0.peerjs.com ~NOTFOUND, MAP prosto-sozvon-signal.rr9sbdd8yb.chatgpt.site ~NOTFOUND');";
await writeFile(path.join(root,'main.cjs'),`const {app}=require('electron');app.setPath('userData',require('node:path').join(__dirname,'profile'));${fault}require('../../electron/main.cjs');`);
const app=await _electron.launch({args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',root]});
let page;
try {
  page=await app.firstWindow();page.setDefaultTimeout(20000);
  await app.evaluate(({ipcMain})=>{ipcMain.removeHandler('copy-text');ipcMain.handle('copy-text',(_,text)=>{globalThis.testNetworkReport=text;});});
  await page.locator('#network-badge[data-state="error"]').waitFor();
  await page.getByLabel('Ваше имя').fill('Проверка');
  await page.getByRole('button',{name:'Создать комнату',exact:true}).click();
  await page.getByRole('alert').filter({hasText:proxyFault?'Прокси':'адрес сервера'}).waitFor();
  await page.locator('#open-network').click();
  await page.locator('#check-network:not([disabled])').waitFor();
  await page.getByRole('button',{name:'Скопировать отчёт'}).click();
  await page.getByText('Отчёт скопирован. Его можно вставить в сообщение.').waitFor();
  const report=await app.evaluate(()=>globalThis.testNetworkReport);
  assert.match(report,proxyFault?/ERR_PROXY_CONNECTION_FAILED/:/ERR_NAME_NOT_RESOLVED/);assert.match(report,new RegExp(version.replaceAll('.','\\.')));assert.doesNotMatch(report,/Проверка|token=|sozvon-[a-f0-9]{32}/);
  await page.screenshot({path:'test-results/network-error.png'});
  await page.getByRole('button',{name:'Восстановить соединение',exact:true}).click();
  await page.locator('#check-network:not([disabled])').waitFor();
  // The DNS fault remains deliberately forced. The UI must not claim recovery.
  await page.locator(`#network-badge[data-state="${proxyFault?'ready':'error'}"]`).waitFor();
  if(proxyFault)assert.equal(await page.locator('#alert').isVisible(),false,'A recovered connection must clear the old server error');
  assert.equal(await page.locator('#reset-network').isVisible(),true);
  await page.locator('#reset-network').click();await page.locator('#check-network:not([disabled])').waitFor();
  await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1000,700));
  await page.screenshot({path:'test-results/home-compact.png'});
  const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,button:document.getElementById('join-room').getBoundingClientRect().bottom,height:innerHeight}));
  assert.ok(layout.scroll<=layout.width);assert.ok(layout.button<layout.height,'Join button must remain visible in a short desktop window');
  console.log(`PASS: real ${proxyFault?'proxy':'DNS'} failure identified; sanitized report; ${proxyFault?'connection restored after proxy repair':'persistent fault is not reported as fixed'}; reset works; compact controls visible.`);
}catch(error){if(page){console.log('ALERT',await page.locator('#alert').textContent());console.log('NATIVE',await page.evaluate(()=>window.desktop.getNetworkInfo()));await page.screenshot({path:'test-results/network-failure.png'});}throw error;}
finally{await app.close();}
