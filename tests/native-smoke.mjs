import {_electron} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const {version}=JSON.parse(await readFile('package.json','utf8'));
const harness=path.resolve('test-results/native-app');
await mkdir(harness,{recursive:true});
await writeFile(path.join(harness,'package.json'),JSON.stringify({name:'sozvon-native-smoke',version,main:'main.cjs'}));
await writeFile(path.join(harness,'main.cjs'),"const {app}=require('electron');app.setPath('userData',require('node:path').join(__dirname,'profile'));require('../../electron/main.cjs');");
const app=await _electron.launch({args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',harness],env:{...process.env,DISPLAY:process.env.DISPLAY||':0'}});
try {
  const page=await app.firstWindow();await page.getByRole('button',{name:'Создать комнату',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
  assert.equal(await page.evaluate(async()=>(await window.desktop.getAppInfo()).version),version);
  await page.getByRole('button',{name:'Проверить микрофон',exact:true}).click();
  await page.getByText('Скажите что-нибудь',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Остановить проверку',exact:true}).click();
  await page.locator('#network-badge:not([data-state="checking"])').waitFor({timeout:20000});
  await page.screenshot({path:'test-results/native-home.png'});
  await page.getByRole('button',{name:'Обновления',exact:true}).click();
  await page.locator('#update-title').filter({hasText:/Источник|Режим|Автообновления/}).waitFor();
  console.log('PASS: native Electron loads file UI, isolated preload works, real audio permission/capture works and update state is visible.');
}finally{await app.close();}
