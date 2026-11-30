const fs=require('node:fs/promises');
const path=require('node:path');
module.exports=async({appOutDir,electronPlatformName})=>{
  if(electronPlatformName!=='win32')return;
  const files=[],dirs=[];
  async function scan(dir,relative=''){
    for(const entry of await fs.readdir(dir,{withFileTypes:true})){
      const name=path.join(relative,entry.name);
      if(entry.isDirectory()){await scan(path.join(dir,entry.name),name);dirs.push(name);}
      else files.push(name);
    }
  }
  await scan(appOutDir);
  const win=name=>name.replaceAll('/','\\');
  const lines=[...files.map(name=>`Delete "$INSTDIR\\${win(name)}"`),...dirs.map(name=>`RMDir "$INSTDIR\\${win(name)}"`)];
  await fs.writeFile(path.join(__dirname,'../electron/uninstall-files.nsh'),lines.join('\n')+'\n');
};
