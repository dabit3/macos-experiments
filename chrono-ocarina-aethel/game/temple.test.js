import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act,makeRun,SONG,step,TABLETS,wardenPhase} from './temple.js';

const neutral={x:0,y:0,guard:false};
function advance(s, seconds, input=neutral) {
  for(let i=0;i<Math.ceil(seconds*50);i++) step(s,.02,input);
}

test('starts seeded and caps a suspended frame',()=>{
  const a=makeRun(), b=makeRun();
  act(a,'sword');act(b,'sword');
  step(a,15,neutral);
  assert.equal(a.elapsed,.04);
  step(b,.04,neutral);
  advance(a,.14);advance(b,.14);
  assert.ok(a.particles.length);
  assert.deepEqual(a.particles,b.particles);
});

test('shield blocks; an undefended run ends without scoring',()=>{
  const s=makeRun();
  advance(s,5,{...neutral,guard:true});
  assert.equal(s.hero.hp,5);
  assert.equal(s.flags.shield,true);
  advance(s,12);
  assert.equal(s.mode,'loss');
  assert.equal(s.score,0);
});

test('sentry gate, bow switch, ordered song, grapple, and exposed Warden',()=>{
  const s=makeRun(), p=s.hero;
  const [sentry,,boss]=s.enemies;
  advance(s,1.4,{x:1,y:0,guard:false});
  assert.ok(p.x<450,'closed gate stops movement');
  p.impulse=null;
  p.x=sentry.x-54;p.y=sentry.y;p.face={x:1,y:0};
  for(let i=0;i<3;i++) {
    act(s,'sword');advance(s,.36,{...neutral,guard:true});
  }
  assert.ok(s.cleared);
  const sw=s.markers.b[0];
  p.x=sw.x;p.y=sw.y+180;p.face={x:0,y:-1};
  act(s,'bow');advance(s,.55);
  assert.ok(s.shrine);
  Object.assign(p,s.markers.o[0]);
  act(s,'hook');assert.equal(s.rope,null);
  advance(s,.6);act(s,'ocarina');
  act(s,'note2');assert.equal(s.note,0);
  for(const n of SONG) act(s,'note'+n);
  assert.equal(s.phase,'twilight');
  assert.ok(s.effects.some(e=>e.type==='era'));
  advance(s,.22);act(s,'hook');
  assert.ok(s.rope);
  advance(s,.6,{...neutral,guard:true});
  assert.ok(p.x>=s.markers.a[0].x);
  p.x=boss.x-106;p.y=boss.y;p.face={x:1,y:0};
  act(s,'sword');assert.equal(boss.hp,8);
  const phases=new Set(), targeted=new Set();
  for(let i=0;i<850 && s.mode==='play';i++) {
    step(s,.02,{...neutral,guard:true});
    phases.add(wardenPhase(boss));
    if(boss.target) targeted.add(wardenPhase(boss));
    if(boss.mode==='recover') act(s,'sword');
  }
  assert.deepEqual([...phases],[1,2,3]);
  assert.deepEqual([...targeted],[3]);
  assert.equal(s.mode,'win');
  assert.ok(s.score>0);
});

test('inscriptions open only when read nearby',()=>{
  const s=makeRun(), tablet=TABLETS[0];
  assert.equal(s.notice,'');
  Object.assign(s.hero,{x:400,y:300});
  act(s,'read');
  assert.equal(s.notice,'');
  Object.assign(s.hero,{x:tablet.x,y:tablet.y});
  act(s,'read');
  assert.equal(s.voice,tablet.voice);
  assert.equal(s.notice,tablet.line);
  act(s,'read');
  assert.equal(s.noticeTime,0);
});

test('a successful sword hit freezes movement before applying knockback',()=>{
  const s=makeRun(), e=s.enemies[0];
  s.hero.x=e.x-50;
  const x=e.x;
  act(s,'sword');
  assert.equal(e.hp,e.max);
  advance(s,.12);
  const impactX=e.x;
  assert.equal(e.hp,e.max-1);
  assert.ok(s.shake>0);
  step(s,.02,neutral);
  assert.equal(e.x,impactX);
  assert.ok(s.freeze>0);
  step(s,.04,neutral);
  step(s,.04,neutral);
  assert.ok(e.x>x);
});

test('gait is tied to distance and stops against masonry',()=>{
  const s=makeRun(), p=s.hero;
  p.x=126;p.y=300;
  const x=p.x;
  step(s,.02,{...neutral,x:-1});
  assert.ok(x>p.x && x-p.x<225*.02);
  assert.ok(Math.abs(p.travel-(x-p.x)/66)<1e-6);
  advance(s,.5,{...neutral,x:-1});
  const planted=p.travel;
  advance(s,.2,{...neutral,x:-1});
  assert.equal(p.travel,planted);
  assert.equal(p.pace,0);
});

test('the Warden targeted slam hits only inside its flattened rune',()=>{
  for(const [dx,dy,health] of [[0,41,4],[0,44,5],[66,0,4],[69,0,5]]) {
    const s=makeRun(), boss=s.enemies[2];
    Object.assign(boss,{hp:2,mode:'windup',timer:.01,target:{x:1120,y:475},attackReach:68});
    Object.assign(s.hero,{x:1120+dx,y:475+dy});
    step(s,.02,neutral);
    assert.equal(s.hero.hp,health);
  }
});
