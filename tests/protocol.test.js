import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCode, normalizeCode, validName, RoomDirectory, validRoster} from '../src/protocol.js';

test('room codes contain 128 bits and formatted copies normalize', () => {
  const code = createCode();
  assert.match(code, /^[a-f0-9]{32}$/);
  assert.notEqual(createCode(), code);
  assert.equal(normalizeCode('ABCDEF01-23456789-ABCDEF01-23456789'), 'abcdef0123456789abcdef0123456789');
  for (const value of ['', '123456', '<script>', null, 'g'.repeat(32)]) assert.throws(() => normalizeCode(value));
});

test('names are trimmed and empty or oversized names rejected', () => {
  assert.equal(validName('  Саша  '), 'Саша');
  for (const value of ['', '   ', 'a'.repeat(25), null]) assert.throws(() => validName(value));
});

const host = {id:'sozvon-'+ 'a'.repeat(32), name:'Создатель', muted:false};
const guest = n => ({id:'sozvon-'+ n.toString(16).padStart(32, '0'), name:'Друг '+n, muted:false});
test('host roster rejects duplicates and enforces eight participants', () => {
  const room = new RoomDirectory(host);
  for(let n=1;n<8;n++) room.add(guest(n));
  assert.equal(room.snapshot().length,8);
  assert.throws(()=>room.add(guest(8)),/полна/);
  assert.throws(()=>room.add(guest(1)));
  room.remove(guest(7).id);
  room.add(guest(8));
  room.update(guest(8).id,{muted:true,name:'<img src=x>'});
  assert.equal(room.snapshot().find(p=>p.id===guest(8).id).muted,true);
  assert.equal(room.snapshot().find(p=>p.id===guest(8).id).name,'Друг 8');
});

test('untrusted rosters cannot contain duplicate, invalid or missing host identities', () => {
  assert.equal(validRoster([host,guest(1)],host.id),true);
  for(const roster of [[],[guest(1)],[host,host],[{...host,name:''}],[{...host,muted:'false'}],[host,...Array.from({length:8},(_,i)=>guest(i+1))]]) {
    assert.equal(validRoster(roster,host.id),false);
  }
});
