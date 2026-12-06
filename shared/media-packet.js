export const MEDIA_VERSION=1;
export const MIN_PACKET_BYTES=45;
export const MAX_PACKET_BYTES=8192;
export const MAX_BUNDLE_FRAMES=10;
const hex=/^[a-f0-9]{32}$/;
const utf8=new TextEncoder();
const invalid=()=>new Error('Некорректный аудиопакет.');
const toHex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
const fromHex=value=>Uint8Array.from(value.match(/../g),n=>parseInt(n,16));
function bytesOf(value){
  if(value instanceof ArrayBuffer)return new Uint8Array(value);
  if(ArrayBuffer.isView(value))return new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
  throw invalid();
}

export async function deriveRoomSecrets(code){
  if(typeof code!=='string' || !hex.test(code))throw invalid();
  const raw=fromHex(code);
  const domain=utf8.encode('prosto-sozvon:room:v1:');
  const address=new Uint8Array(domain.length+raw.length);address.set(domain);address.set(raw,domain.length);
  const roomId=toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',address)));
  const source=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:utf8.encode('prosto-sozvon:media:v1'),info:utf8.encode('AES-GCM room audio')},source,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  return {roomId,key};
}

export function inspectMediaPacket(value){
  const bytes=bytesOf(value);
  if(bytes.length<MIN_PACKET_BYTES || bytes.length>MAX_PACKET_BYTES || bytes[0]!==MEDIA_VERSION)throw invalid();
  return {senderId:toHex(bytes.subarray(1,17)),header:bytes.subarray(0,17),iv:bytes.subarray(17,29),ciphertext:bytes.subarray(29)};
}

function encodeBundle(sequence,frames){
  if(!Number.isInteger(sequence) || sequence<0 || sequence>0xffffffff || !Array.isArray(frames) || !frames.length || frames.length>MAX_BUNDLE_FRAMES)throw invalid();
  let length=5,last=-Infinity;
  for(const frame of frames){
    if(!Number.isSafeInteger(frame.timestamp) || frame.timestamp< -120000 || frame.timestamp<=last || !(frame.data instanceof Uint8Array) || !frame.data.length || frame.data.length>1275)throw invalid();
    last=frame.timestamp;length+=10+frame.data.length;
  }
  if(length+45>MAX_PACKET_BYTES)throw invalid();
  const bytes=new Uint8Array(length),view=new DataView(bytes.buffer);
  view.setUint32(0,sequence);bytes[4]=frames.length;let offset=5;
  for(const frame of frames){view.setFloat64(offset,frame.timestamp);view.setUint16(offset+8,frame.data.length);bytes.set(frame.data,offset+10);offset+=10+frame.data.length;}
  return bytes;
}

function decodeBundle(value){
  const bytes=new Uint8Array(value),view=new DataView(value);
  if(bytes.length<5 || !bytes[4] || bytes[4]>MAX_BUNDLE_FRAMES)throw invalid();
  const sequence=view.getUint32(0),frames=[];let offset=5,last=-Infinity;
  for(let i=0;i<bytes[4];i++){
    if(offset+10>bytes.length)throw invalid();
    const timestamp=view.getFloat64(offset),size=view.getUint16(offset+8);offset+=10;
    if(!Number.isSafeInteger(timestamp) || timestamp< -120000 || timestamp<=last || !size || size>1275 || offset+size>bytes.length)throw invalid();
    frames.push({timestamp,data:bytes.slice(offset,offset+size)});offset+=size;last=timestamp;
  }
  if(offset!==bytes.length)throw invalid();
  return {sequence,frames};
}

export async function encryptMediaPacket(key,senderId,sequence,frames){
  if(typeof senderId!=='string' || !hex.test(senderId))throw invalid();
  const plaintext=encodeBundle(sequence,frames);
  const header=new Uint8Array(17);header[0]=MEDIA_VERSION;header.set(fromHex(senderId),1);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:header,tagLength:128},key,plaintext));
  const packet=new Uint8Array(29+ciphertext.length);packet.set(header);packet.set(iv,17);packet.set(ciphertext,29);return packet;
}

export async function decryptMediaPacket(key,packet){
  const {senderId,header,iv,ciphertext}=inspectMediaPacket(packet);
  const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:header,tagLength:128},key,ciphertext);
  return {senderId,...decodeBundle(decoded)};
}

export class MediaReplayGuard {
  constructor(){this.latest=new Map();}
  accept(id,sequence){
    if(!Number.isInteger(sequence) || sequence<0 || sequence>0xffffffff || sequence<=(this.latest.get(id)??-1))return false;
    this.latest.set(id,sequence);return true;
  }
  remove(id){this.latest.delete(id);}
}
