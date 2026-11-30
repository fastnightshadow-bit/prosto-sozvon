import {build,Platform,Arch} from 'electron-builder';
await build({targets:Platform.WINDOWS.createTarget(['nsis','zip'],Arch.x64),publish:'never',config:process.platform==='win32'?{}:{nsis:{script:'electron/installer.nsi'}}});
