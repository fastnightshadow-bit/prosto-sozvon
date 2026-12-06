import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deriveRoomSecrets,encryptMediaPacket,decryptMediaPacket,inspectMediaPacket,MediaReplayGuard} from '../shared/media-packet.js';

const code='0123456789abcdef0123456789abcdef';
const sender='a'.repeat(32);
const frames=[{timestamp:20000,data:new Uint8Array([0x78,0x33,0x12])},{timestamp:40000,data:new Uint8Array([0x78,0x34])}];

test('room address is separated from the encryption key and repeatable',async()=>{
  const first=await deriveRoomSecrets(code),second=await deriveRoomSecrets(code);
  assert.match(first.roomId,/^[a-f0-9]{64}$/);
  assert.equal(first.roomId,second.roomId);
  assert.notEqual(first.roomId,(await deriveRoomSecrets('b'.repeat(32))).roomId);
  assert.equal(first.key.extractable,false);
  await assert.rejects(deriveRoomSecrets('short'));
});

test('encrypted Opus bundle round trips with authenticated sender and sequence',async()=>{
  const {key}=await deriveRoomSecrets(code);
  const packet=await encryptMediaPacket(key,sender,7,frames);
  assert.equal(inspectMediaPacket(packet).senderId,sender);
  const decoded=await decryptMediaPacket(key,packet);
  assert.equal(decoded.senderId,sender);assert.equal(decoded.sequence,7);
  assert.deepEqual(decoded.frames,frames);
  const again=await encryptMediaPacket(key,sender,7,frames);
  assert.notDeepEqual(packet,again,'each packet must have a fresh nonce');
});

test('wrong room key, edited sender, payload corruption and truncation are rejected',async()=>{
  const {key}=await deriveRoomSecrets(code);
  const packet=await encryptMediaPacket(key,sender,0,frames);
  await assert.rejects(decryptMediaPacket((await deriveRoomSecrets('b'.repeat(32))).key,packet));
  for(const index of [1,17,packet.length-1]){
    const changed=packet.slice();changed[index]^=1;
    await assert.rejects(decryptMediaPacket(key,changed));
  }
  for(const size of [0,44,8193])assert.throws(()=>inspectMediaPacket(new Uint8Array(size)));
  await assert.rejects(encryptMediaPacket(key,sender,0,[]));
  await assert.rejects(encryptMediaPacket(key,sender,0,[{timestamp:NaN,data:new Uint8Array([1])}]));
});

test('replays and delayed old packets are rejected independently for every sender',()=>{
  const guard=new MediaReplayGuard();
  assert.equal(guard.accept(sender,9),true);
  assert.equal(guard.accept(sender,9),false);
  assert.equal(guard.accept(sender,8),false);
  assert.equal(guard.accept('b'.repeat(32),0),true);
  assert.equal(guard.accept(sender,10),true);
});
