import {_electron} from 'playwright-core';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
await mkdir('test-results',{recursive:true});
await build({entryPoints:['tests/probe-ice.entry.js'],bundle:true,format:'iife',globalName:'iceProbe',outfile:'test-results/probe.js'});
const server=createServer(async(req,res)=>{
  if(req.url==='/probe.js'){res.setHeader('Content-Type','application/javascript');res.end(await readFile('test-results/probe.js'));}
  else res.end('<!doctype html><script src="/probe.js"></script>');
});
await new Promise(r=>server.listen(9013,'127.0.0.1',r));
const browser=await _electron.launch({args:['--no-sandbox','tests/electron-harness.cjs'],env:{...process.env,DISPLAY:process.env.DISPLAY || ':0',XDG_CACHE_HOME:'/tmp/sozvon-test-cache',XDG_CONFIG_HOME:'/tmp/sozvon-test-config',SOZVON_TEST_URL:'http://127.0.0.1:9013'}});
try {
  const page=await browser.firstWindow();await page.goto('http://127.0.0.1:9013');
  const config=JSON.parse(await readFile('config.json','utf8'));
  const result=await page.evaluate(config=>iceProbe.probe(config),config);
  console.log(JSON.stringify(result,null,2));
  await writeFile('test-results/public-turn.json',JSON.stringify(result,null,2));
  if(!result.relay)process.exitCode=1;
}finally{await browser.close();await new Promise(r=>server.close(r));}
