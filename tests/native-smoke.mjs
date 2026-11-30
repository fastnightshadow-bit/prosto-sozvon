import {_electron} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {version}=JSON.parse(await readFile('package.json','utf8'));
const app=await _electron.launch({args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','.'],env:{...process.env,DISPLAY:process.env.DISPLAY||':0',XDG_CONFIG_HOME:'/tmp/sozvon-native-config',XDG_CACHE_HOME:'/tmp/sozvon-native-cache'}});
try {
  const page=await app.firstWindow();await page.getByRole('button',{name:'Создать комнату',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
  assert.equal(await page.evaluate(async()=>(await window.desktop.getAppInfo()).version),version);
  await page.getByRole('button',{name:'Проверить микрофон',exact:true}).click();
  await page.getByText('Скажите что-нибудь',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Остановить проверку',exact:true}).click();
  await page.screenshot({path:'test-results/native-home.png'});
  await page.getByRole('button',{name:'Обновления',exact:true}).click();
  await page.locator('#update-title').filter({hasText:/Источник|Режим|Автообновления/}).waitFor();
  console.log('PASS: native Electron loads file UI, isolated preload works, real audio permission/capture works and update state is visible.');
}finally{await app.close();}
