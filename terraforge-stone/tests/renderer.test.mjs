import test from 'node:test';
import assert from 'node:assert/strict';
import {pickTerrain} from '../game/renderer.mjs';

const world=Array.from({length:5},(_,y)=>Array.from({length:5},(_,x)=>(
  x===2&&y===2?{x,y,z:2,kind:'ledge'}:{x,y,z:0,kind:'grass'}
)));

test('selects the elevated top over the ground behind a ledge',()=>{
  const ground=2-2*.68/(2*.52);
  assert.equal(pickTerrain(world,ground,ground),world[2][2]);
  assert.equal(pickTerrain(world,1,3),world[3][1]);
  assert.equal(pickTerrain(world,-2,-2),null);
});

test('selects an exposed ledge face rather than ground behind it',()=>{
  const shift=.66/(2*.52);
  assert.equal(pickTerrain(world,2.501-shift,2-shift),world[2][2]);
  assert.equal(pickTerrain(world,2-shift,2.501-shift),world[2][2]);
});
