import {test} from 'node:test';
import assert from 'node:assert/strict';
import {iceConfiguration} from '../src/audio.js';

test('a local signalling server works with no STUN entries',async()=>{
  const config=await iceConfiguration({stun:[],openRelay:false});
  assert.deepEqual(config.iceServers,[]);
});
