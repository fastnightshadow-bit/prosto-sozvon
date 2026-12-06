import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PcmPlaybackBuffer} from '../src/relay-audio-worklet.js';

test('jitter buffer waits for initial audio then plays actual samples',()=>{
  const buffer=new PcmPlaybackBuffer(8,4);
  buffer.push(new Float32Array([0.1,0.2]));
  assert.deepEqual([...buffer.read(2)],[0,0]);
  buffer.push(new Float32Array([0.3,0.4]));
  assert.deepEqual(buffer.read(4),new Float32Array([0.1,0.2,0.3,0.4]));
  assert.deepEqual([...buffer.read(2)],[0,0]);
});

test('slow playback drops stale audio and never grows beyond its capacity',()=>{
  const buffer=new PcmPlaybackBuffer(8,2);
  buffer.push(new Float32Array([1,2,3,4,5,6]));
  buffer.push(new Float32Array([7,8,9,10,11,12]));
  assert.ok(buffer.length<=8);
  assert.deepEqual([...buffer.read(8)],[5,6,7,8,9,10,11,12]);
  buffer.push(new Float32Array([1,2,3,4,5,6,7,8,9,10]));
  assert.deepEqual([...buffer.read(8)],[3,4,5,6,7,8,9,10]);
});
