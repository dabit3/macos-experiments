import {makeRun,act,step,areaName,nearbyTablet,wardenPhase,SONG,GLYPHS} from './temple.js';
import {makePainter,drawMinimap} from './paint.js';

const byId=id=>document.getElementById(id);
const [world,ink,cover,hud,play,notes,joystick]=['world','ink','cover','hud','play','notes','joystick'].map(byId);
const nativeKeys=new Set(['mute','read','pause-button']);
const code={
  KeyW:'up',ArrowUp:'up',KeyS:'down',ArrowDown:'down',KeyA:'left',ArrowLeft:'left',
  KeyD:'right',ArrowRight:'right',KeyJ:'sword',Space:'sword',KeyK:'shield',KeyL:'bow',
  KeyI:'hook',KeyO:'ocarina',KeyE:'read',Escape:'pause',Digit1:'note0',Digit2:'note1',Digit3:'note2',Enter:'start'
};
const keys=new Set(), shieldPointers=new Set();
const saveKey='aethel.best.v1';
let best=0, painter, state, view='title', previous=0, lastPad=[], serial='', endingAt=0, finish=0, tallyTime=0;
let jsPointer=null, direction={x:0,y:0}, muted=false, ac, soundFiles;
const samples={};
best=readBest();

function readBest() {
  try { return Math.max(best,Number(localStorage.getItem(saveKey))||0); }
  catch { return best; }
}

function decodeSounds() {
  if(!ac||!soundFiles) return;
  for(const [name,data] of Object.entries(soundFiles))
    ac.decodeAudioData(data).then(b=>samples[name]=b).catch(()=>{});
  soundFiles=null;
}

function audio() {
  if(!ac) {
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context) return;
    ac=new Context();
    decodeSounds();
  }
  if(ac.state==='suspended') ac.resume().catch(()=>{});
}

function sound(name,pitch) {
  if(muted||!ac||ac.state!=='running'||!samples[name]) return;
  const src=ac.createBufferSource(), gain=ac.createGain();
  src.buffer=samples[name];src.playbackRate.value=pitch;gain.gain.value=name==='ocarina'?.35:.24;
  src.connect(gain).connect(ac.destination);src.start();
}

function start() {
  if(!painter || performance.now()<endingAt+400 && endingAt) return;
  audio(); state=makeRun(); view='playing'; serial=''; finish=0; painter.reset();
  cover.hidden=true;byId('ending').hidden=true;hud.hidden=false;
  byId('game').dataset.scene='play';
  play.blur();byId('retry').blur();
}

function end() {
  const win=state.mode==='win';
  if(win) {
    best=readBest();
    if(state.score>best) {
      best=state.score;
      try { localStorage.setItem(saveKey,String(best)); } catch {}
    }
  }
  view='ending';endingAt=performance.now();tallyTime=0;hud.hidden=true;
  byId('game').dataset.scene='ending';
  byId('ending').hidden=false;byId('ending').dataset.outcome=state.mode;
  byId('result').textContent=win?'Victory':'Defeat';
  byId('score-tally').hidden=!win;byId('retry').focus();
  drawTally(0);
}

function drawTally(dt) {
  tallyTime=Math.min(1,tallyTime+dt/1.65);
  const t=1-(1-tallyTime)**3;
  const count=value=>Math.floor(Math.floor(value)*t);
  const time=count(state.elapsed);
  const values=[`${Math.floor(time/60)}:${String(time%60).padStart(2,'0')}`,count(state.hero.hp),
    count(state.score).toLocaleString(),count(best).toLocaleString()];
  ['run-time','run-hearts','run-score','run-best'].forEach((id,i)=>{
    const output=byId(id);
    if(output.value!==String(values[i])) output.value=values[i];
  });
}

function showBest() { byId('best').textContent=best?'BEST SCORE · '+best.toLocaleString():''; }
function pauseGame() {
  if(view==='playing' && state.mode==='play') {
    view='paused';keys.clear();shieldPointers.clear();resetJoystick();
    byId('game').dataset.scene='paused';
    byId('pause').hidden=false;hud.inert=true;byId('resume').focus();
  } else if(view==='paused') {
    view='playing';byId('game').dataset.scene='play';byId('pause').hidden=true;hud.inert=false;byId('resume').blur();
  }
}
function trigger(action) {
  if(action==='pause') { pauseGame();return; }
  if(view==='paused') return;
  if(view!=='playing') { start();return; }
  if(action!=='start') act(state,action);
}

window.addEventListener('keydown',e=>{
  const action=code[e.code];
  if(!action || e.altKey||e.metaKey||e.ctrlKey) return;
  if(nativeKeys.has(e.target.id) && (e.code==='Enter'||e.code==='Space')) return;
  if(view==='paused' && (e.code==='Enter'||e.code==='Space')) return;
  e.preventDefault();
  const fresh=!e.repeat&&!keys.has(e.code);
  keys.add(e.code);
  if(fresh) { audio(); trigger(action); }
});
window.addEventListener('keyup',e=>{keys.delete(e.code);});
window.addEventListener('blur',()=>{keys.clear();shieldPointers.clear();resetJoystick();});
play.disabled=true;
play.addEventListener('click',start);
byId('retry').addEventListener('click',start);
byId('pause-button').addEventListener('click',pauseGame);
byId('resume').addEventListener('click',pauseGame);
byId('read').addEventListener('click',()=>trigger('read'));
byId('mute').addEventListener('click',e=>{
  audio(); muted=!muted; e.currentTarget.textContent=muted?'×':'♪';
  e.currentTarget.setAttribute('aria-pressed',String(muted)); e.currentTarget.blur();
});
for(const b of document.querySelectorAll('[data-action]')) {
  const action=b.dataset.action;
  b.addEventListener('pointerdown',e=>{
    if(e.button!==0) return;
    e.preventDefault(); audio();
    if(action==='shield') { shieldPointers.add(e.pointerId);b.setPointerCapture(e.pointerId); }
    else trigger(action);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])
    b.addEventListener(type,e=>shieldPointers.delete(e.pointerId));
  b.addEventListener('click',e=>{if(e.detail===0) trigger(action);});
}

function resetJoystick() {
  jsPointer=null; direction={x:0,y:0};joystick.firstElementChild.style.transform='';
}
function position(e) {
  const b=joystick.getBoundingClientRect();
  const x=e.clientX-b.left-b.width/2,y=e.clientY-b.top-b.height/2;
  const m=Math.hypot(x,y), n=Math.max(30,m);
  direction=m<8?{x:0,y:0}:{x:x/n,y:y/n};
  joystick.firstElementChild.style.transform=`translate(${direction.x*28}px,${direction.y*28}px)`;
}
joystick.addEventListener('pointerdown',e=>{
  if(jsPointer!==null||e.button!==0) return;
  e.preventDefault(); audio(); jsPointer=e.pointerId; joystick.setPointerCapture(e.pointerId);position(e);
});
joystick.addEventListener('pointermove',e=>{if(e.pointerId===jsPointer) position(e);});
for(const type of ['pointerup','pointercancel','lostpointercapture'])
  joystick.addEventListener(type,e=>{if(e.pointerId===jsPointer) resetJoystick();});

function controller() {
  const p=Array.from(navigator.getGamepads?.()??[]).find(Boolean);
  if(!p) { lastPad=[]; return {x:0,y:0,guard:false}; }
  const pressed=i=>!!p.buttons[i]?.pressed;
  const prev=lastPad; lastPad=p.buttons.map(b=>b.pressed);
  const newPress=i=>pressed(i)&&!prev[i];
  const axis=i=>Math.abs(p.axes[i]||0)>.24?p.axes[i]:0;
  const x=axis(0)+Number(pressed(15))-Number(pressed(14)), y=axis(1)+Number(pressed(13))-Number(pressed(12));
  if((view==='playing'||view==='paused') && newPress(9)) pauseGame();
  else if((view==='title'||view==='ending') && (lastPad.some((b,i)=>b&&!prev[i])||view==='title'&&(x||y))) start();
  else if(view==='playing') {
    const actions=state.tune?{0:'note0',2:'note1',3:'note2',5:'ocarina'}:
      {0:'sword',2:'bow',3:'hook',5:'ocarina'};
    for(const [button,action] of Object.entries({...actions,8:'read'})) if(newPress(Number(button))) trigger(action);
  }
  return {x,y,guard:pressed(1)||pressed(4)};
}

function updateHud() {
  const area=areaName(state.hero.x), tablet=nearbyTablet(state), warden=state.enemies[2];
  const values=[state.hero.hp,state.phase,state.cleared,area,state.tune,state.note,state.kills,
    warden.hp,state.hero.guard,tablet?.voice,state.noticeTime>0?state.notice:''];
  const key=values.join('|');
  if(key===serial) return;serial=key;
  byId('area').textContent=area;
  byId('hearts').innerHTML=Array.from({length:5},(_,i)=>`<i class="relic ${i<state.hero.hp?'life':'empty'}"></i>`).join('');
  byId('hearts').setAttribute('aria-label',`Health: ${state.hero.hp} of 5`);
  byId('phase').setAttribute('aria-label',state.phase==='day'?'Daylight':'Twilight');
  byId('phase').dataset.era=state.phase;
  byId('rupees').textContent=String(state.kills*5).padStart(2,'0');
  byId('keys').textContent=state.cleared?'1':'0';
  byId('boss').hidden=state.hero.x<990;
  byId('boss').dataset.phase=wardenPhase(warden);
  byId('boss').querySelector('progress').value=warden.hp;
  byId('dialog').hidden=state.noticeTime<=0;
  byId('voice').textContent=state.voice;
  byId('notice').textContent=state.noticeTime>0?state.notice:'';
  byId('read').hidden=!tablet||state.tune||state.noticeTime>0;
  notes.hidden=!state.tune;
  byId('sequence').textContent=SONG.map((n,i)=>i<state.note?'✓':GLYPHS[n]).join(' ');
  document.querySelector('[data-action="shield"]').classList.toggle('active',state.hero.guard);
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt=Math.min(.12,(now-(previous||now))/1000);previous=now;
  const pad=controller();
  if(view==='ending') { if(tallyTime<1) drawTally(dt); return; }
  if(view!=='playing') return;
  const down=action=>[...keys].some(k=>code[k]===action);
  const input={
    x:Number(down('right'))-Number(down('left'))+direction.x+pad.x,
    y:Number(down('down'))-Number(down('up'))+direction.y+pad.y,
    guard:pad.guard||down('shield')||shieldPointers.size>0
  };
  while(dt>0) {
    if(state.mode==='play') step(state,Math.min(dt,.04),input);
    else {
      const tick=Math.min(dt,.04);
      finish+=tick;
      state.shake=Math.max(0,state.shake-tick);
      if(state.mode==='win') state.enemies[2].death+=tick;
    }
    dt-=.04;
  }
  for(const [name,pitch] of state.sounds.splice(0)) sound(name,pitch);
  painter.draw(state,finish);updateHud();drawMinimap(byId('minimap'),state);
  if(finish>.7) end();
}

showBest();
try {
  const audioFiles=Promise.all(['sword','bow','hook','ocarina'].map(async name=>{
    const url=new URL('../assets/audio/'+name+'.wav',import.meta.url);
    const r=await fetch(url);if(!r.ok) throw new Error('Could not load '+url.pathname);
    return [name,await r.arrayBuffer()];
  }));
  [painter,soundFiles]=await Promise.all([makePainter(world,ink),audioFiles.then(Object.fromEntries)]);
  decodeSounds();
  play.disabled=false;requestAnimationFrame(frame);
} catch(error) {
  byId('fatal').textContent=error.message+'. Serve the project over HTTP or open the standalone build.';
  byId('fatal').hidden=false;
}
