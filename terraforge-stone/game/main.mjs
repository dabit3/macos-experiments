import {canCraft, craft, create, jump, recipes, tick, use} from './sim.mjs';
import {makeRenderer} from './renderer.mjs';
import {asset} from './assets.mjs';

const $=id=>document.getElementById(id);
const canvas=$('world'), start=$('start'), hotbar=$('hotbar'), hud=$('hud'), outcome=$('outcome');
const icon=id=>`<i class="icon ${id}" aria-hidden="true"></i>`;
const keys=new Set(), stick=$('thumbstick');
let stickPointer=null, stickX=0, stickY=0, bannerUntil=0;
const motionKeys={KeyW:'up',ArrowUp:'up',KeyA:'left',ArrowLeft:'left',KeyS:'down',ArrowDown:'down',KeyD:'right',ArrowRight:'right'};
const gameKeys=new Set([...Object.keys(motionKeys),'Digit1','Digit2','Digit3','Digit4','KeyC','KeyE','KeyQ','ShiftLeft','ShiftRight','Space','Enter']);
let blueprint, render, state, ready=false, selection=0, aim=null, last=0, alertUntil=0, best=0;
let padButtons=[], audio, masterGain, muted=false, musicAt=0, chordIndex=0;
const clips=new Map();
const map=$('minimap'), mapContext=map.getContext('2d');
const mapGround=document.createElement('canvas'), ground=mapGround.getContext('2d');
const palette={grass:'#354f42',trail:'#918660',water:'#204a60',ridge:'#85868a',ledge:'#676b7a',cave:'#254356',forest:'#34493a',granite:'#9ca4a5',iron:'#5abbaf',camp:'#ffba62',nest:'#b17b77'};
const floats=[];
let origin, lessonStart=0, showedForge=false;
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
    masterGain=audio.createGain();
    masterGain.connect(audio.destination);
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
  voice.connect(volume).connect(masterGain); voice.start();
}
function tone(frequency,start,duration,level,type='sine'){
  const wave=audio.createOscillator(), volume=audio.createGain();
  wave.type=type;wave.frequency.value=frequency;
  volume.gain.setValueAtTime(.0001,start);
  volume.gain.exponentialRampToValueAtTime(level,start+Math.min(duration*.12,.42));
  volume.gain.exponentialRampToValueAtTime(.0001,start+duration);
  wave.connect(volume).connect(masterGain);
  wave.start(start);wave.stop(start+duration+.02);
}
function ambience(){
  if(!state||muted||audio?.state!=='running'||!['day','night'].includes(state.stage)||audio.currentTime<musicAt) return;
  const dark=state.stage==='night', now=audio.currentTime, chord=chordIndex++%4;
  const notes=(dark?[[55,82.41,130.81],[49,73.42,116.54],[55,82.41,138.59],[41.2,61.74,103.83]]:[[73.42,110,146.83],[65.41,98,130.81],[87.31,130.81,174.61],[55,82.41,146.83]])[chord];
  for(const note of notes) tone(note,now,4.7,dark?.024:.016);
  for(let i=0;i<3;i++) tone(notes[(i+chord)%3]*(dark?2:4),now+.8*i,1.6,dark?.009:.014,'triangle');
  musicAt=now+3.5;
}
function notify(event,data) {
  if(event==='sound') sound(data);
  if(!muted&&audio?.state==='running'&&['end','night','hurt','ember-hit'].includes(event)){
    const now=audio.currentTime;
    if(event==='end') [110,164.81,data.stage==='won'?220:130.81].forEach((note,i)=>tone(note,now+i*.13,1.35,.032,'triangle'));
    else if(event==='night') {
      for(const [i, note] of [73.42,98,73.42].entries()) {
        const at=now+i*.28;
        tone(note,at,1.65,.086,'triangle');
        tone(note*2.01,at,1.15,.023,'sawtooth');
        tone(note*.995,at,1.75,.035,'triangle');
      }
    }
    else tone(event==='hurt'?62:96,now,.31,.046,'triangle');
  }
  if(event==='message') {
    if(data.startsWith('+')){
      const pickup=document.createElement('span');
      pickup.className='pickup'; pickup.textContent=data.replace(' gathered','');
      $('pickups').append(pickup);
      floats.push({pickup,x:state.player.x,y:state.player.y,t:performance.now()});
    } else {
      $('message').textContent=data; $('message').classList.add('active'); alertUntil=performance.now()+1700;
    }
  }
  if(event==='placed') {
    const pickup=document.createElement('span');
    pickup.className='pickup placed'; pickup.innerHTML=icon(data.item.icon);
    pickup.setAttribute('aria-label',data.item.title+' placed');
    $('pickups').append(pickup);
    floats.push({pickup,x:data.tile.x,y:data.tile.y,t:performance.now()});
  }
  if(event==='night') {
    $('dusk').hidden=true;
    $('nightfall').hidden=false;
    bannerUntil=performance.now()+3000;
    $('message').classList.remove('active');
  }
  if(event==='end') {
    const won=data.stage==='won';
    best=Math.max(best,data.score); store.set(saveKey,''+best);
    outcome.classList.toggle('won',won);
    $('outcome-title').textContent=won?'Dawn Breaks':'The Valley Fell';
    $('score').textContent=data.score; $('best').textContent=best; $('kills').textContent=data.kills;
    hud.hidden=true; outcome.hidden=false; $('restart').focus({preventScroll:true});
  }
}
hotbar.innerHTML=recipes.map((r,i)=>`<button class="slot" data-slot="${i}" aria-label="${r.title}: ${r.desc}" title="${r.title} · ${r.desc}" aria-pressed="false">${icon(r.icon)}<small></small><kbd>${i+1}</kbd></button>`).join('');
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
function mapPosition(x,y){
  return [104+(x-y-1)*3.85,95+(x+y-24)*3.35];
}
function drawMap(){
  const dot=(x,y,color,r)=>{
    const [a,b]=mapPosition(x,y);
    mapContext.fillStyle=color; mapContext.beginPath(); mapContext.arc(a,b,r,0,2*Math.PI); mapContext.fill();
  };
  mapContext.clearRect(0,0,map.width,map.height);
  mapContext.drawImage(mapGround,0,0);
  dot(state.camp.x,state.camp.y,'#ffae55',4.5);
  for(const e of state.enemies) dot(e.x,e.y,'#ff765f',2.8);
  dot(state.player.x,state.player.y,'#fff3c9',4);
}
function syncHUD() {
  const {stage,time,elapsed,bag,stock,player,fire}=state;
  const night=stage==='night', span=night?time.night:time.day, left=Math.max(0,Math.ceil(span-elapsed));
  setText('phase',night?'Nightfall':'Daylight');
  setText('phase-icon',night?'':'☀');
  $('clock').classList.toggle('night',night);
  $('clock').style.setProperty('--progress',`${100*(left/span)}%`);
  $('clock').setAttribute('aria-label',`${left} seconds until ${night?'dawn':'nightfall'}`);
  for(const [id,n] of Object.entries(bag)) setText('bag-'+id,n);
  for(const [id,value] of [['health',player.hp],['fire',fire]]){
    $(id).style.setProperty('--missing',`${100-value}%`);
    $(id).setAttribute('aria-valuenow',Math.ceil(value));
    setText(id+'-text',Math.ceil(value));
  }
  for(let i=1;i<recipes.length;i++){
    const r=recipes[i], count=stock[r.id], label=count||'';
    const text=slots[i].querySelector('small');
    if(text.textContent!==String(label)) text.textContent=label;
  }
  $('craft').disabled=selection===0;
  $('craft').classList.toggle('affordable',canCraft(state,selection));
  setText('tool-name',recipes[selection].title);
  $('use').dataset.tool=recipes[selection].icon;
  $('use').lastElementChild.textContent=selection===0?'Swing':'Place';
  drawMap();
}
function worldCues(now){
  const p=state.player, age=now-lessonStart, moved=Math.hypot(p.x-origin.x,p.y-origin.y)>.45;
  const cue=(text)=>{const el=$('lesson');if(el.dataset.cue!==text){el.dataset.cue=text;el.innerHTML=text;}};
  const place=(el,x,y,z,dy=0)=>{
    const [a,b]=render.project(x,y,z);
    el.style.left=Math.max(el.offsetWidth/2+4,Math.min(innerWidth-el.offsetWidth/2-4,a))+'px';
    el.style.top=Math.max(el.offsetHeight+4,b+dy)+'px';
  };
  const touch=matchMedia('(pointer:coarse)').matches;
  const pad=padButtons.length>0;
  const key=(k,label)=>`<span class="key-prompt"><kbd>${k}</kbd><span>${label}</span></span>`;
  let point=p;
  if(state.stage==='night') cue('');
  else if(!moved&&!state.mined&&age<11000) cue(key(touch?'◉':pad?'LS':'WASD','Move'));
  else if(!state.mined&&age<21000){
    point=state.world.flat().reduce((close,t)=>t.hits&&(!close||Math.hypot(t.x-p.x,t.y-p.y)<Math.hypot(close.x-p.x,close.y-p.y))?t:close,null)??p;
    cue(key(touch?'Tap':pad?'A':'Click','Mine'));
  } else if(state.mined&&!showedForge&&age<34000){
    if(Object.values(state.stock).some(Boolean)||state.builds.size) showedForge=true;
    cue(touch?key('2','Torch')+key('⚒','Forge'):pad?key('X','Forge'):key('2','Torch')+key('C','Forge'));
  } else if(Object.values(state.stock).some(Boolean)) cue(key(touch?'Tap':pad?'A':'Click','Place'));
  else if(state.builds.size&&age<41000){point=state.camp;cue(key('☾','Nightfall'));}
  else cue('');
  place($('lesson'),point.x,point.y,2.5);
  place($('message'),p.x,p.y,2.7,-26);
  for(let i=floats.length-1;i>=0;i--){
    const {pickup,x,y,t}=floats[i], progress=(now-t)/1600;
    if(progress>=1){pickup.remove();floats.splice(i,1);continue;}
    pickup.style.opacity=String(1-progress**2);
    place(pickup,x,y,1.7,-55*progress);
  }
}
function begin() {
  if(!ready) return;
  enableAudio(); clearInputs(); select(0);
  state=create(blueprint,notify);
  origin={x:state.player.x,y:state.player.y}; lessonStart=performance.now(); showedForge=false;
  $('pickups').replaceChildren(); floats.length=0; $('message').classList.remove('active');
  $('title').hidden=true; outcome.hidden=true; hud.hidden=false;
  $('dusk').hidden=false;
  $('nightfall').hidden=true;
  syncHUD(); canvas.focus({preventScroll:true});
}
function act(point) {if(state) {enableAudio(); use(state,selection,point);}}
function make() {if(state) {enableAudio(); craft(state,selection);}}
start.addEventListener('click',begin);
$('restart').addEventListener('click',begin);
slots.forEach((slot,i)=>slot.addEventListener('click',()=>select(i)));
$('craft').addEventListener('click',make);
$('use').addEventListener('click',()=>act());
$('vault').addEventListener('click',()=>{if(state)jump(state);});
$('dusk').addEventListener('click',()=>{if(state?.stage==='day') state.ready=true;});
$('sound-toggle').addEventListener('click',()=>{
  muted=!muted;
  if(masterGain) {
    const now=audio.currentTime;
    masterGain.gain.cancelAndHoldAtTime(now);
    masterGain.gain.linearRampToValueAtTime(muted?0:1,now+.035);
  }
  const button=$('sound-toggle'), label=muted?'Unmute sound':'Mute sound';
  button.setAttribute('aria-label',label); button.title=label;
  button.textContent=muted?'×':'♪';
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
  if(e.code in motionKeys||e.code.startsWith('Shift')) keys.add(e.code);
  else if(e.code.startsWith('Digit')) select(Number(e.code.slice(-1))-1);
  else if(e.code==='KeyC'&&!e.repeat) make();
  else if(e.code==='KeyQ'&&!e.repeat) jump(state);
  else if(e.code==='KeyE'||e.code==='Space') act();
});
window.addEventListener('keyup',e=>keys.delete(e.code));
function clearStick() {
  stickPointer=null;stickX=0;stickY=0;
  stick.style.removeProperty('--dx');stick.style.removeProperty('--dy');
}
function clearInputs() {keys.clear();clearStick();aim=null;}
window.addEventListener('blur',clearInputs);
document.addEventListener('visibilitychange',()=>{clearInputs(); last=0;});
canvas.addEventListener('pointermove',e=>{if(e.pointerType==='mouse') aim={x:e.clientX,y:e.clientY};});
canvas.addEventListener('pointerleave',()=>{aim=null;});
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0) return;
  canvas.focus({preventScroll:true});
  if(state) act(render.pick(state.world,e.clientX,e.clientY));
});
function steer(e) {
  if(e.pointerId!==stickPointer) return;
  const rect=stick.getBoundingClientRect(), radius=rect.width*.33;
  const x=e.clientX-rect.x-rect.width*.5,y=e.clientY-rect.y-rect.height*.5;
  const length=Math.hypot(x,y), visual=Math.max(1,length/radius);
  stickX=length>radius*.14?x/(visual*radius):0;
  stickY=length>radius*.14?y/(visual*radius):0;
  stick.style.setProperty('--dx',x/visual+'px');stick.style.setProperty('--dy',y/visual+'px');
}
stick.addEventListener('pointerdown',e=>{
  if(stickPointer!==null)return;
  e.preventDefault();stickPointer=e.pointerId;stick.setPointerCapture(e.pointerId);aim=null;steer(e);
});
stick.addEventListener('pointermove',steer);
for(const type of ['pointerup','lostpointercapture','pointercancel'])
  stick.addEventListener(type,e=>{if(e.pointerId===stickPointer)clearStick();});
function controller() {
  const pad=[...navigator.getGamepads?.()??[]].find(Boolean);
  if(!pad) {padButtons=[];return [0,0];}
  const held=i=>!!pad.buttons[i]?.pressed, press=i=>held(i)&&!padButtons[i];
  if(ready && (!state || !outcome.hidden)) {
    if(press(0)||press(9)) begin();
  } else if(state) {
    if(press(4)) select((selection+3)%4);
    if(press(5)) select((selection+1)%4);
    if(press(1)) jump(state);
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
    ambience();
    const inputs=new Set([...keys].map(k=>motionKeys[k]));
    const sx=px+stickX+Number(inputs.has('right'))-Number(inputs.has('left'));
    const sy=py+stickY+Number(inputs.has('down'))-Number(inputs.has('up'));
    const motion=[(sx+sy)*Math.SQRT1_2,(sy-sx)*Math.SQRT1_2];
    const steps=Math.max(1,Math.ceil(dt/.04));
    const sprint=keys.has('ShiftLeft')||keys.has('ShiftRight')||padButtons[10];
    for(let i=0;i<steps;i++) tick(state,dt/steps,motion,sprint);
    render.render(state,selection,aim,now/1000,dt);
    if(!hud.hidden) worldCues(now);
    if(now>hudTime&&!hud.hidden) {hudTime=now+85;syncHUD();}
    if(now>alertUntil) $('message').classList.remove('active');
    if(now>bannerUntil) $('nightfall').hidden=true;
  }
  requestAnimationFrame(frame);
}
Promise.all([loadPlan(),makeRenderer(canvas)]).then(([plan,renderer])=>{
  blueprint=plan;render=renderer;ready=true;start.disabled=false;
  mapGround.width=map.width; mapGround.height=map.height;
  for(let y=0;y<plan.length;y++) for(let x=0;x<plan[y].length;x++){
    const [a,b]=mapPosition(x,y);
    ground.fillStyle=palette[plan[y][x][0]];ground.beginPath();ground.moveTo(a,b-3.7);ground.lineTo(a+4.2,b);
    ground.lineTo(a,b+3.7);ground.lineTo(a-4.2,b);ground.fill();
  }
  start.firstElementChild.textContent='Enter the Valley';
  $('title-status').textContent='Press Enter';
  requestAnimationFrame(frame);
}).catch(error=>{
  start.firstElementChild.textContent='Valley unavailable';
  $('title-status').textContent=error.message+' Serve this folder over HTTP.';
});
