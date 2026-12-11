import {canCraft, craft, create, recipes, tick, use} from './sim.mjs';
import {makeRenderer} from './renderer.mjs';
import {asset} from './assets.mjs';

const $=id=>document.getElementById(id);
const canvas=$('world'), start=$('start'), hotbar=$('hotbar'), hud=$('hud'), outcome=$('outcome');
const icon=id=>`<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const keys=new Set(), touches=new Map();
const motionKeys={KeyW:'up',ArrowUp:'up',KeyA:'left',ArrowLeft:'left',KeyS:'down',ArrowDown:'down',KeyD:'right',ArrowRight:'right'};
const gameKeys=new Set([...Object.keys(motionKeys),'Digit1','Digit2','Digit3','Digit4','KeyC','KeyE','Space','Enter']);
let blueprint, render, state, ready=false, selection=0, aim=null, last=0, alertUntil=0, best=0;
let padButtons=[], audio, muted=false;
const clips=new Map();
const saveKey='terraforge:best:1';
const store={get(key){try{return localStorage.getItem(key);}catch{return null;}},
  set(key,value){try{localStorage.setItem(key,value);}catch{/* best remains available for this tab */}}};
best=Number.parseInt(store.get(saveKey),10)||0;

async function loadPlan() {
  const image=new Image();
  image.src=asset('plan/map_plan.png');
  const [legend]=await Promise.all([
    fetch(asset('plan/surface_legend.json')).then(r=>{
      if(!r.ok) throw Error('The surface legend could not be loaded.');
      return r.json();
    }),image.decode(),
  ]);
  const plan=document.createElement('canvas');
  plan.width=image.width; plan.height=image.height;
  const ctx=plan.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,0);
  const pixels=ctx.getImageData(0,0,image.width,image.height).data;
  const tiles=new Map(Object.entries(legend).map(([id,[hex,z]])=>[Number.parseInt(hex.slice(1),16),[id,z]]));
  return Array.from({length:image.height},(_,y)=>Array.from({length:image.width},(_,x)=>{
    const p=(y*image.width+x)*4, tile=tiles.get(pixels[p]*65536+pixels[p+1]*256+pixels[p+2]);
    if(!tile) throw Error('Unknown map surface at '+x+','+y);
    return tile;
  }));
}
function enableAudio() {
  if(muted) return;
  if(!audio) {
    const Context=window.AudioContext??window.webkitAudioContext;
    if(!Context) return;
    try {audio=new Context();} catch {return;}
    for (const {id} of recipes) {
      void fetch(asset('audio/'+id+'.wav'))
        .then(r=>r.arrayBuffer()).then(data=>audio.decodeAudioData(data)).then(buffer=>clips.set(id,buffer)).catch(()=>{});
    }
  }
  if(audio.state==='suspended') void audio.resume().catch(()=>{});
}
function sound(id) {
  if(muted || audio?.state!=='running' || !clips.has(id)) return;
  const voice=audio.createBufferSource(), volume=audio.createGain();
  voice.buffer=clips.get(id); voice.playbackRate.value=.91+Math.random()*.18;
  volume.gain.value=id==='turret'?.25:.36;
  voice.connect(volume).connect(audio.destination); voice.start();
}
function notify(event,data) {
  if(event==='sound') sound(data);
  if(event==='message') {
    $('message').textContent=data; $('message').classList.add('active'); alertUntil=performance.now()+2800;
  }
  if(event==='night') {
    $('phase-icon').setAttribute('href','#moon');
    $('objective').textContent='Keep the ember alive';
    $('field-detail').textContent='Hold the camp until sunrise. Strike nearby creatures with your pickaxe or fire from a bolt turret.';
    $('dusk').hidden=true;
  }
  if(event==='end') {
    const won=data.stage==='won';
    best=Math.max(best,data.score); store.set(saveKey,''+best);
    $('outcome-kicker').textContent=won?'FIELD REPORT · DAWN':'FIELD REPORT · LOST';
    $('outcome-title').textContent=won?'The ember endures':'The valley fell';
    $('outcome-text').textContent=won?'Dawn breaks over a valley that still belongs to you.':data.fire<=0?'The siege smothered the campfire before dawn.':'The cave creatures overran your defenses.';
    $('score').textContent=data.score; $('best').textContent=best; $('kills').textContent=data.kills;
    hud.hidden=true; outcome.hidden=false; $('restart').focus({preventScroll:true});
  }
}
hotbar.innerHTML=recipes.map((r,i)=>`<button class="slot" data-slot="${i}" aria-label="${r.title}: ${r.desc}" aria-pressed="false">${icon(r.icon)}<strong>${r.title}</strong><small>${r.desc}</small><kbd>${i+1}</kbd></button>`).join('');
const slots=[...hotbar.querySelectorAll('button')];
function select(i) {
  selection=i;
  slots.forEach((slot,n)=>slot.setAttribute('aria-pressed',String(i===n)));
  aim=null;
}
function setText(id,value) {
  const node=$(id), str=String(value);
  if(node.textContent!==str) node.textContent=str;
}
function syncHUD() {
  const {stage,time,elapsed,bag,stock,player,fire}=state;
  const night=stage==='night', left=Math.max(0,Math.ceil((night?time.night:time.day)-elapsed));
  setText('timer',Math.floor(left/60)+':'+String(left%60).padStart(2,'0'));
  setText('phase',night?'NIGHT SIEGE':'DAYLIGHT');
  setText('phase-caption',night?'UNTIL DAWN':'UNTIL NIGHTFALL');
  for(const [id,n] of Object.entries(bag)) setText('bag-'+id,n);
  $('health').value=player.hp; $('fire').value=fire;
  setText('health-text',Math.ceil(player.hp)); setText('fire-text',Math.ceil(fire));
  for(let i=1;i<recipes.length;i++){
    const r=recipes[i], count=stock[r.id], label=count?`${count} READY`:r.desc;
    const text=slots[i].querySelector('small');
    if(text.textContent!==label) text.textContent=label;
    slots[i].title=r.title+' · '+r.desc;
  }
  $('craft').disabled=selection===0;
  $('craft').classList.toggle('affordable',canCraft(state,selection));
  $('use').lastElementChild.textContent=selection===0?'Mine / strike':'Place';
}
function begin() {
  if(!ready) return;
  enableAudio(); keys.clear(); touches.clear(); select(0);
  state=create(blueprint,notify);
  $('title').hidden=true; outcome.hidden=true; hud.hidden=false;
  $('phase-icon').setAttribute('href','#sun'); $('dusk').hidden=false;
  $('objective').textContent='Prepare the valley';
  $('field-detail').textContent='Quarry granite, fell timber, and head east toward the cavern for iron. Build around the campfire before dark.';
  notify('message','Mine nearby timber and granite. Defend the campfire before dark.');
  syncHUD(); canvas.focus({preventScroll:true});
}
function act(point) {if(state) {enableAudio(); use(state,selection,point);}}
function make() {if(state) {enableAudio(); craft(state,selection);}}
start.addEventListener('click',begin);
$('restart').addEventListener('click',begin);
slots.forEach((slot,i)=>slot.addEventListener('click',()=>select(i)));
$('craft').addEventListener('click',make);
$('use').addEventListener('click',()=>act());
$('dusk').addEventListener('click',()=>{if(state?.stage==='day') state.ready=true;});
$('sound-toggle').addEventListener('click',()=>{
  muted=!muted;
  const button=$('sound-toggle'), label=muted?'Unmute sound':'Mute sound';
  button.setAttribute('aria-label',label); button.title=label;
  button.querySelector('use').setAttribute('href',muted?'#mute':'#sound');
  if(!muted) enableAudio();
});
window.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||!gameKeys.has(e.code)) return;
  if(e.target.closest?.('button') && ['Enter','Space'].includes(e.code)) return;
  e.preventDefault();
  if(!state || !outcome.hidden) {
    if(!e.repeat && (!state || ['Enter','Space'].includes(e.code))) begin();
    if(!state || !outcome.hidden) return;
    if(!(e.code in motionKeys)) return;
  }
  if(e.code in motionKeys) keys.add(e.code);
  else if(e.code.startsWith('Digit')) select(Number(e.code.slice(-1))-1);
  else if(e.code==='KeyC'&&!e.repeat) make();
  else if(e.code==='KeyE'||e.code==='Space') act();
});
window.addEventListener('keyup',e=>keys.delete(e.code));
function clearInputs() {keys.clear();touches.clear();aim=null;}
window.addEventListener('blur',clearInputs);
document.addEventListener('visibilitychange',()=>{clearInputs(); last=0;});
canvas.addEventListener('pointermove',e=>{if(e.pointerType==='mouse') aim={x:e.clientX,y:e.clientY};});
canvas.addEventListener('pointerleave',()=>{aim=null;});
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0) return;
  canvas.focus({preventScroll:true});
  if(state) act(render.pick(state.world,e.clientX,e.clientY));
});
for(const button of document.querySelectorAll('[data-motion]')){
  button.addEventListener('pointerdown',e=>{
    e.preventDefault(); button.setPointerCapture(e.pointerId); touches.set(e.pointerId,button.dataset.motion); aim=null;
  });
  for(const type of ['pointerup','lostpointercapture','pointercancel']) button.addEventListener(type,e=>touches.delete(e.pointerId));
}
function controller() {
  const pad=[...navigator.getGamepads?.()??[]].find(Boolean);
  if(!pad) {padButtons=[];return [0,0];}
  const held=i=>!!pad.buttons[i]?.pressed, press=i=>held(i)&&!padButtons[i];
  if(ready && (!state || !outcome.hidden)) {
    if(press(0)||press(9)) begin();
  } else if(state) {
    if(press(4)) select((selection+3)%4);
    if(press(5)) select((selection+1)%4);
    if(press(2)) make();
    if(held(0)||held(7)) act();
    if(press(9)&&state.stage==='day') state.ready=true;
  }
  padButtons=pad.buttons.map(b=>b.pressed);
  const axis=i=>Math.abs(pad.axes[i]??0)>.22?pad.axes[i]:0;
  return [axis(0)+Number(held(15))-Number(held(14)),axis(1)+Number(held(13))-Number(held(12))];
}
let hudTime=0;
function frame(now) {
  const dt=last?Math.min((now-last)/1000,.12):0;
  last=now;
  const [px,py]=controller();
  if(state) {
    const inputs=new Set([...keys].map(k=>motionKeys[k]).concat([...touches.values()]));
    const sx=px+Number(inputs.has('right'))-Number(inputs.has('left'));
    const sy=py+Number(inputs.has('down'))-Number(inputs.has('up'));
    const motion=[(sx+sy)*Math.SQRT1_2,(sy-sx)*Math.SQRT1_2];
    const steps=Math.max(1,Math.ceil(dt/.04));
    for(let i=0;i<steps;i++) tick(state,dt/steps,motion);
    render.render(state,selection,aim,now/1000,dt);
    if(now>hudTime&&!hud.hidden) {hudTime=now+85;syncHUD();}
    if(now>alertUntil) $('message').classList.remove('active');
  }
  requestAnimationFrame(frame);
}
Promise.all([loadPlan(),makeRenderer(canvas)]).then(([plan,renderer])=>{
  blueprint=plan;render=renderer;ready=true;start.disabled=false;
  start.firstElementChild.textContent='Enter the valley';
  $('title-status').textContent='ENTER TO BEGIN  ·  KEYBOARD / TOUCH / GAMEPAD';
  requestAnimationFrame(frame);
}).catch(error=>{
  start.firstElementChild.textContent='Valley unavailable';
  $('title-status').textContent=error.message+' Serve this folder over HTTP.';
});
