import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createUpdateController}=require('../electron/updater.cjs');
class UpdateService extends EventEmitter {
  setFeedURL(options){this.feed=options;}
  async checkForUpdates(){this.requests=(this.requests||0)+1;}
  quitAndInstall(...args){this.installs=(this.installs||0)+1;this.installArguments=args;}
}
test('missing release source is reported honestly and does not make network requests',async()=>{
  const updater=new UpdateService();const controller=createUpdateController({updater,appVersion:'0.1.0',isPackaged:true,feedUrl:null,onState(){},canRestart:()=>true});
  controller.start();await controller.check();assert.equal(controller.getState().status,'unconfigured');assert.equal(updater.requests,undefined);controller.stop();
});
test('startup checks automatically, downloads in background and installs on normal quit',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const updater=new UpdateService();const controller=createUpdateController({updater,appVersion:'0.1.0',isPackaged:true,feedUrl:'https://github.com/example/app/releases/latest/download/',onState(){},canRestart:()=>true});
  controller.start();t.mock.timers.tick(6000);await new Promise(r=>setImmediate(r));
  assert.equal(updater.requests,1);assert.equal(updater.autoDownload,true);assert.equal(updater.autoInstallOnAppQuit,true);assert.equal(updater.allowDowngrade,false);
  updater.emit('download-progress',{percent:37});assert.equal(controller.getState().progress,37);
  updater.emit('update-downloaded',{version:'0.2.0'});assert.equal(controller.getState().status,'downloaded');
  assert.equal(updater.installs,undefined,'finishing a download must never interrupt a call');
  assert.deepEqual(controller.install(),{ok:true});assert.equal(updater.installs,1);assert.deepEqual(updater.installArguments,[true,true]);controller.stop();
});
test('an in-flight update check owns the download promise too',async()=>{
  let finish;const updater=new UpdateService();updater.checkForUpdates=async()=>({downloadPromise:new Promise(r=>finish=r)});
  const controller=createUpdateController({updater,appVersion:'0.1.0',isPackaged:true,feedUrl:'https://github.com/example/app/releases/latest/download/',onState(){},canRestart:()=>true});
  controller.start();let settled=false;const request=controller.check().then(()=>settled=true);await new Promise(r=>setImmediate(r));
  try{assert.equal(settled,false);}finally{finish();await request;controller.stop();}
});
test('portable builds never download an installer into a different installation',async()=>{
  const updater=new UpdateService();const controller=createUpdateController({updater,appVersion:'0.1.0',isPackaged:true,isInstalled:false,feedUrl:'https://github.com/example/app/releases/latest/download/',onState(){},canRestart:()=>true});
  controller.start();await controller.check();assert.equal(controller.getState().status,'portable');assert.equal(updater.requests,undefined);controller.stop();
});
test('an active call blocks a manual restart, preserving downloaded update',()=>{
  const updater=new UpdateService();const controller=createUpdateController({updater,appVersion:'0.1.0',isPackaged:true,feedUrl:'https://github.com/example/app/releases/latest/download/',onState(){},canRestart:()=>false});
  controller.start();updater.emit('update-downloaded',{version:'0.2.0'});
  assert.equal(controller.install().ok,false);assert.equal(updater.installs,undefined);assert.equal(controller.getState().status,'downloaded');controller.stop();
});
test('parallel checks share a request and network failure remains retryable',async()=>{
  let reject;const updater=new UpdateService();updater.checkForUpdates=()=>new Promise((_,r)=>reject=r);
  const controller=createUpdateController({updater,appVersion:'0.1.0',isPackaged:true,feedUrl:'https://github.com/example/app/releases/latest/download/',onState(){},canRestart:()=>true});
  controller.start();const first=controller.check();assert.equal(controller.check(),first);await new Promise(r=>setImmediate(r));reject(new Error('offline'));await first;
  assert.equal(controller.getState().status,'error');updater.checkForUpdates=async()=>{};await controller.check();controller.stop();
});
