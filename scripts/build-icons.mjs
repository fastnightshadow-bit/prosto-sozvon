import {readFile,writeFile} from 'node:fs/promises';
import {Resvg} from '@resvg/resvg-js';

const svg=await readFile(new URL('../src/icon.svg',import.meta.url));
const render=size=>Buffer.from(new Resvg(svg,{fitTo:{mode:'width',value:size},font:{loadSystemFonts:false}}).render().asPng());
const sizes=[16,24,32,48,64,128,256];
const images=sizes.map(render);
const header=Buffer.alloc(6+sizes.length*16);
header.writeUInt16LE(1,2);
header.writeUInt16LE(sizes.length,4);
let offset=header.length;
sizes.forEach((size,index)=>{
  const entry=6+index*16;
  header[entry]=size===256?0:size;
  header[entry+1]=size===256?0:size;
  header.writeUInt16LE(1,entry+4);
  header.writeUInt16LE(32,entry+6);
  header.writeUInt32LE(images[index].length,entry+8);
  header.writeUInt32LE(offset,entry+12);
  offset+=images[index].length;
});
await writeFile(new URL('../electron/icon.png',import.meta.url),render(512));
await writeFile(new URL('../electron/icon.ico',import.meta.url),Buffer.concat([header,...images]));
console.log('App icons built: PNG 512px and ICO 16–256px.');
