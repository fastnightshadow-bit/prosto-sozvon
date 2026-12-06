import * as esbuild from 'esbuild';
import {readFile,mkdir,copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

export async function build({outdir='dist',config}={}) {
  config ||= JSON.parse(await readFile('config.json','utf8'));
  const {version}=JSON.parse(await readFile('package.json','utf8'));
  await mkdir(outdir,{recursive:true});
  await esbuild.build({entryPoints:['src/app.js'],bundle:true,format:'iife',target:'chrome140',outfile:path.join(outdir,'app.js'),define:{__CONFIG__:JSON.stringify(config),__APP_VERSION__:JSON.stringify(version)},minify:true,legalComments:'eof'});
  for(const file of ['index.html','styles.css','icon.svg','avatars.png','relay-audio-worklet.js'])await copyFile(path.join('src',file),path.join(outdir,file));
  console.log('Application built: '+outdir);
}
if(process.argv[1]===fileURLToPath(import.meta.url))await build();
