import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {load}=require('js-yaml');
const pkg=JSON.parse(await readFile('package.json','utf8'));
if(process.env.GITHUB_REF_NAME!==`v${pkg.version}`)throw new Error('Git tag must equal v'+pkg.version);
if(process.argv.includes('--artifacts')){
  const manifest=load(await readFile('release/latest.yml','utf8'));
  if(manifest.version!==pkg.version)throw new Error('Update manifest version differs from app version');
  if(!Array.isArray(manifest.files) || !manifest.files.length)throw new Error('No release files');
  for(const entry of manifest.files){
    const name=decodeURIComponent(entry.url);
    if(path.basename(name)!==name || !name.endsWith('.exe'))throw new Error('Invalid installer filename');
    const file=path.join('release',name),contents=await readFile(file);
    if((await stat(file)).size!==entry.size || createHash('sha512').update(contents).digest('base64')!==entry.sha512)throw new Error('Installer size/hash mismatch');
    if(contents.readUInt16LE(0)!==0x5a4d)throw new Error('Invalid Windows executable');
  }
}
console.log('Release version and artifacts verified: '+pkg.version);
