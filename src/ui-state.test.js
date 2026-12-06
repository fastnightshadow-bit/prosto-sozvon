import {test} from 'node:test';
import assert from 'node:assert/strict';
import {callDuration,participantLabel,parseContacts,saveContact} from './ui-state.js';

test('duration remains accurate after an hour and ignores negative or absent starts',()=>{
  assert.equal(callDuration(0),'00:00');
  assert.equal(callDuration(65900),'01:05');
  assert.equal(callDuration(3661000),'1:01:01');
  assert.equal(callDuration(-500),'00:00');
  assert.equal(callDuration(NaN),'00:00');
});
test('participant count uses Russian endings',()=>{
  assert.equal(participantLabel(1),'1 участник');
  assert.equal(participantLabel(2),'2 участника');
  assert.equal(participantLabel(8),'8 участников');
});
test('malformed stored contacts cannot crash the contacts dialog',()=>{
  assert.deepEqual(parseContacts('{'),[]);
  assert.deepEqual(parseContacts('null'),[]);
  assert.deepEqual(parseContacts('[null,{"name":1,"code":null}]'),[]);
  assert.deepEqual(parseContacts(JSON.stringify([{name:'  Друг  ',code:'a'.repeat(32)}, {name:'Друг',code:'a'.repeat(32)}, {name:'Неверный',code:'expired'}])),[{name:'Друг',code:'a'.repeat(32)}]);
});
test('saved contacts normalize invitations, update repeated room names, and reject invalid codes',()=>{
  const existing=[{name:'Друг',code:'a'.repeat(32)}];
  assert.deepEqual(saveContact(existing,' Илья ','AAAAAAAA-AAAAAAAA-AAAAAAAA-AAAAAAAA'),[{name:'Илья',code:'a'.repeat(32)}]);
  assert.throws(()=>saveContact(existing,'','a'.repeat(32)));
  assert.throws(()=>saveContact(existing,'Имя','incorrect'));
  assert.equal(existing[0].name,'Друг');
});
