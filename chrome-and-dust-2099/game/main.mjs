import {createArena, WEAPONS, seeded} from './arena.mjs';
import {createView, url} from './view.mjs';

const $=id=>document.getElementById(id);
const ui=Object.fromEntries(['shell','viewport','title','outcome','hud','start','target','bearing',
  'hostiles','health','healthbar','ammo','weapon','equipment','visor-state','feed','damage','reticle',
  'pause','again','home','result-title','result-copy','results','stick','look','touch','error',
  'compass-ticks','weapon-icon','controls','bindings'].map(id=>[id,$(id)]));
const touchPlasma=ui.touch.querySelector('[data-act=grenade] span');
let touchMode=matchMedia('(pointer: coarse)').matches;
ui.shell.classList.toggle('touch-mode',touchMode);
const keys=new Set();
const stick={id:null,x:0,y:0,dx:0,dy:0};
const look={id:null,x:0,y:0};
const buttons={KeyQ:'visor',KeyG:'grenade',KeyR:'reload',Digit1:'revolver',Digit2:'scattergun'};
const RADIANS=180/Math.PI;
let plan,view,arena,phase='title',pointer=false,tapFire=false,previous=0,feedTime=0,hitTime=0,damageTime=0;
let audio=null,sounds={},pitch=seeded(2107);

function clearInput() {
  keys.clear();pointer=false;tapFire=false;
  stick.id=look.id=null;stick.dx=stick.dy=0;
  ui.stick.firstElementChild.style.transform='';
}
function toggle(phaseName) {
  phase=phaseName;
  ui.shell.dataset.phase=phase;
  ui.title.hidden=phase!=='title';
  ui.hud.hidden=phase==='title';
  ui.outcome.hidden=phase==='title'||phase==='play';
}
function capture() {
  if (touchMode) return;
  try {
    ui.viewport.firstElementChild.requestPointerLock()?.catch(()=>{});
  } catch {
    // Drag-to-look remains available if embedded pointer lock is denied.
  }
}
function initAudio() {
  if (audio) {audio.resume().catch(()=>{});return;}
  if (!window.AudioContext) return;
  audio=new AudioContext();
  audio.resume().catch(()=>{});
  for (const name of ['revolver','scattergun','plasma','visor'])
    fetch(url('audio/'+name+'.wav')).then(response=>response.arrayBuffer())
      .then(data=>audio.decodeAudioData(data)).then(buffer=>{sounds[name]=buffer;}).catch(()=>{});
}
function sound(name,gain=.36) {
  if (!audio||!sounds[name]) return;
  const source=audio.createBufferSource(), level=audio.createGain();
  source.buffer=sounds[name];source.playbackRate.value=.95+pitch()*.1;
  level.gain.value=gain;source.connect(level);level.connect(audio.destination);
  source.start();
}
function showFeed(text) {ui.feed.textContent=text;feedTime=2.2;}
function begin() {
  if(!view)return;
  clearInput();initAudio();
  arena=createArena(plan);view.reset(arena.state);
  hitTime=damageTime=0;
  pitch=seeded(2107);toggle('play');capture();
  showFeed('BOUNTY SIGNAL ACQUIRED');
}
function resume() {
  if(phase!=='pause')return;
  clearInput();toggle('play');capture();initAudio();
}
function overlay(next) {
  if(phase!=='play')return;
  const s=arena.state;
  clearInput();toggle(next);
  if (document.pointerLockElement) document.exitPointerLock();
  ui['result-title'].textContent={pause:'PAUSED',win:'BOUNTY CLOSED',loss:'SIGNAL LOST'}[next];
  ui['result-copy'].textContent={pause:'SECTOR 07',win:'ROGUE SYNTH RETIRED',loss:'SUIT OFFLINE'}[next];
  ui.results.hidden=next==='pause';
  ui.results.textContent=`${String(s.kills).padStart(2,'0')} NEUTRALIZED  /  ${Math.floor(s.time)} S  /  ${s.player.hp}% SUIT`;
  ui.again.firstChild.textContent=next==='pause'?'RESUME CONTRACT ':'REDEPLOY ';
  ui.again.focus({preventScroll:true});
}
function turn(dx,dy,touch=false) {
  if(phase!=='play')return;
  const p=arena.state.player;
  p.yaw=(p.yaw+dx*(touch?.0058:.0023))%(Math.PI*2);
  p.pitch=Math.max(-1.24,Math.min(1.2,p.pitch-dy*(touch?.0046:.0023)));
}
function dispatch(name) {if(phase==='play')arena.action(name);}
const isTouchPointer=e=>e.pointerType==='touch'||e.pointerType==='pen';
function switchPointer(e) {
  const touch=isTouchPointer(e);
  if (!touch && e.pointerType!=='mouse') return;
  if (touchMode===touch) return;
  touchMode=touch;
  clearInput();
  ui.shell.classList.toggle('touch-mode',touchMode);
  if (touchMode && document.pointerLockElement) document.exitPointerLock();
}
document.addEventListener('pointerdown',switchPointer,true);
document.addEventListener('pointermove',e=>{if(e.pointerType==='mouse')switchPointer(e);},true);
ui.start.addEventListener('click',begin);
ui.controls.addEventListener('click',()=>{
  ui.bindings.hidden=!ui.bindings.hidden;
  ui.controls.setAttribute('aria-expanded',String(!ui.bindings.hidden));
});
ui.again.addEventListener('click',()=>phase==='pause'?resume():begin());
ui.home.addEventListener('click',()=>{
  toggle('title');ui.shell.classList.remove('thermal');ui.damage.style.opacity='0';ui.start.focus();
});
ui.pause.addEventListener('click',()=>overlay('pause'));
document.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='mouse'||e.button!==0||phase!=='play'||touchMode||
    !(ui.viewport.contains(e.target)||ui.touch.contains(e.target)))return;
  pointer=true;dispatch('fire');if(!document.pointerLockElement)capture();
});
document.addEventListener('pointerup',e=>{if(e.pointerType==='mouse')pointer=false;});
document.addEventListener('mousemove',e=>{
  if(document.pointerLockElement||pointer)turn(e.movementX,e.movementY);
});
document.addEventListener('pointerlockchange',()=>{
  ui.pause.hidden=Boolean(document.pointerLockElement);
  if (!document.pointerLockElement && phase==='play' && !touchMode) overlay('pause');
});
window.addEventListener('blur',()=>{if(phase==='play')overlay('pause');});
document.addEventListener('keydown',e=>{
  if(e.code==='Escape' && phase==='play'){overlay('pause');return;}
  if(phase!=='play')return;
  if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
  keys.add(e.code);
  if (!e.repeat&&buttons[e.code])dispatch(buttons[e.code]);
});
document.addEventListener('keyup',e=>keys.delete(e.code));
ui.stick.addEventListener('pointerdown',e=>{
  if(!isTouchPointer(e)||stick.id!==null)return;
  stick.id=e.pointerId;stick.x=e.clientX;stick.y=e.clientY;
  ui.stick.setPointerCapture(e.pointerId);
});
ui.stick.addEventListener('pointermove',e=>{
  if(stick.id!==e.pointerId)return;
  const x=e.clientX-stick.x,y=e.clientY-stick.y,l=Math.max(34,Math.hypot(x,y));
  stick.dx=x/l;stick.dy=y/l;
  ui.stick.firstElementChild.style.transform=`translate(${stick.dx*30}px,${stick.dy*30}px)`;
});
ui.stick.addEventListener('lostpointercapture',e=>{
  if(stick.id!==e.pointerId)return;
  stick.id=null;stick.dx=stick.dy=0;ui.stick.firstElementChild.style.transform='';
});
ui.look.addEventListener('pointerdown',e=>{
  if(!isTouchPointer(e)||look.id!==null)return;
  look.id=e.pointerId;look.x=e.clientX;look.y=e.clientY;
  ui.look.setPointerCapture(e.pointerId);
});
ui.look.addEventListener('pointermove',e=>{
  if(look.id!==e.pointerId)return;
  turn(e.clientX-look.x,e.clientY-look.y,true);
  look.x=e.clientX;look.y=e.clientY;
});
ui.look.addEventListener('lostpointercapture',e=>{if(look.id===e.pointerId)look.id=null;});
for (const button of ui.touch.querySelectorAll('button')) {
  button.addEventListener('pointerdown',e=>{
    if(!isTouchPointer(e))return;
    e.preventDefault();
    button.setPointerCapture(e.pointerId);
    const name=button.dataset.act;
    if(name==='fire')tapFire=true;
    dispatch(name);
  });
  button.addEventListener('lostpointercapture',()=>{if(button.dataset.act==='fire')tapFire=false;});
  button.addEventListener('click',e=>{if(e.detail===0)dispatch(button.dataset.act);});
}
function hud(s) {
  const p=s.player, target=s.bounty;
  const bearing=(Math.round(p.yaw*RADIANS)+360)%360;
  const axis=['N','NE','E','SE','S','SW','W','NW'][Math.round(bearing/45)%8];
  const dx=target.x-p.x,dz=target.z-p.z;
  const off=Math.atan2(Math.sin(Math.atan2(dx,-dz)-p.yaw),Math.cos(Math.atan2(dx,-dz)-p.yaw));
  ui.bearing.textContent=`${String(bearing).padStart(3,'0')}° ${axis}`;
  ui['compass-ticks'].style.translate=`${-bearing % 15 * 2}px 0`;
  ui.target.textContent=`${off<-.18?'‹':off>.18?'›':'◇'} ${Math.round(Math.hypot(dx,dz))} m`;
  ui.hostiles.textContent=`${s.enemies.length-s.kills} HOSTILES`;
  ui.health.textContent=String(p.hp).padStart(2,'0');
  ui.healthbar.style.scale=`${p.hp/100} 1`;
  ui.hud.classList.toggle('critical',p.hp<=25);
  ui.ammo.firstChild.textContent=String(p.ammo[p.weapon]).padStart(2,'0')+' ';
  ui.weapon.textContent=WEAPONS[p.weapon].name;
  ui['weapon-icon'].setAttribute('href',p.weapon?'#scattergun-icon':'#revolver-icon');
  ui.equipment.textContent=String(p.plasma).padStart(2,'0');
  ui['visor-state'].textContent=`${Math.ceil(p.energy)}%`;
  touchPlasma.textContent=p.plasma;
  ui.shell.classList.toggle('thermal',p.thermal);
  ui.damage.style.opacity=Math.min(.87,damageTime*2.8);
  ui.reticle.classList.toggle('hit',hitTime>0);
  if(feedTime<=0)ui.feed.textContent='';
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt=Math.min(.2,(now-(previous||now))/1000);
  previous=now;
  if(!arena||phase!=='play')return;
  const has=(...codes)=>codes.some(c=>keys.has(c));
  if(has('ArrowLeft','ArrowRight'))turn((Number(has('ArrowRight'))-Number(has('ArrowLeft')))*dt*520,0);
  const input={
    forward:Number(has('KeyW','ArrowUp'))-Number(has('KeyS','ArrowDown'))-stick.dy,
    strafe:Number(has('KeyD'))-Number(has('KeyA'))+stick.dx,
    sprint:has('ShiftLeft','ShiftRight'),fire:pointer||tapFire||has('Space')
  };
  const steps=Math.max(1,Math.ceil(dt/.04));
  for(let i=0;i<steps;i++) arena.update(dt/steps,input);
  feedTime-=dt;hitTime-=dt;damageTime-=dt;
  const s=arena.state;
  for (const e of s.events) {
    view.event(e,s.player);
    if(e.type==='feed')showFeed(e.text);
    if(e.type==='fire')sound(e.weapon===1?'scattergun':'revolver');
    if(e.type==='blast')sound('plasma',.5);
    if(e.type==='visor'||e.type==='loaded')sound('visor',.21);
    if(e.type==='enemyFire')sound('revolver',.069);
    if(e.type==='damage')damageTime=.29;
    if(e.type==='hit')hitTime=.23;
  }
  s.events.length=0;
  hud(s);view.draw(s,dt);
  if(s.phase==='win'||s.phase==='loss')overlay(s.phase);
}

try {
  const response=await fetch(url('plan/arena.json'));
  if(!response.ok)throw new Error('Arena data failed to load');
  plan=await response.json();
  view=await createView(ui.viewport,plan);
  ui.start.firstChild.textContent='DEPLOY ';
  ui.start.disabled=false;
  requestAnimationFrame(frame);
} catch(error) {
  console.error(error);
  ui.error.hidden=false;
  ui.error.textContent='WebGL 2 unavailable. Open in a browser with hardware acceleration.';
}
