(() => {
  "use strict";
  const R=SunsetRace, art=RACE_ART, $=id=>document.getElementById(id);
  const el={};
  for(const id of ["title","select","intro","hud","results","wordmark","sound","start","race","skip","again","back","swatches",
    "kart-name","speedlines","item-frame","item","item-empty","item-key","chip","count","lap","clock","rank","ordinal","map",
    "countdown","callout","finish-title","record","leaderboard","splits","touch","unavailable"])el[id]=$(id);
  el.wordmark.src=art.wordmark;el.chip.src=art["items-5"];
  document.body.style.setProperty("--poster","url("+art.key+")");
  if(art.selector)document.body.style.setProperty("--selector","url("+art.selector+")");
  for(const name of ["roulette","plaque"])if(art[name])document.body.style.setProperty("--"+name,"url("+art[name]+")");
  document.documentElement.style.setProperty("--selection",R.CREW[0].color);
  let mode="title",race=R.create(),pick=0,track,modeTime=0,previous=null,callTime=0,announce="",ready=false,finishAt=Infinity;
  const storageKey="sunset.oceandrive.best.v2";
  let storageBest=readBest(),padButtons=[],touchSeen=false,virtual=new Map(),keys=new Set(),lastInput="keyboard",itemPressed=false;
  const keymap={ArrowUp:"go",KeyW:"go",ArrowDown:"brake",KeyS:"brake",ArrowLeft:"left",KeyA:"left",ArrowRight:"right",KeyD:"right",Space:"drift",ShiftLeft:"drift",ShiftRight:"drift",KeyX:"use",KeyE:"use"};
  function readBest(){
    try {const n=Number(localStorage.getItem(storageKey));return Number.isFinite(n)&&n>0?n:Infinity;}
    catch{return Infinity;}
  }
  function saveBest(seconds){
    storageBest=Math.min(storageBest,readBest());
    if(seconds>=storageBest)return false;
    storageBest=seconds;
    try{localStorage.setItem(storageKey,String(seconds));}catch{}
    return true;
  }
  const sound=(()=>{
    let ctx,bus,engine,engineGain,filter,squeal,squealFilter,music,musicBuffer,muted=false;
    const samples=new Map();
    function unlock(){
      if(!ctx){
        const Audio=window.AudioContext||window.webkitAudioContext;
        if(!Audio)return;
        ctx=new Audio();
        bus=ctx.createGain();bus.gain.value=muted?0:.36;bus.connect(ctx.destination);
        engine=ctx.createOscillator();engine.type="triangle";
        filter=ctx.createBiquadFilter();filter.type="lowpass";filter.frequency.value=350;filter.Q.value=.7;
        engineGain=ctx.createGain();engineGain.gain.value=0;engine.connect(filter).connect(engineGain).connect(bus);engine.start();
        const texture=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate),noise=texture.getChannelData(0);
        for(let i=0;i<noise.length;i++)noise[i]=Math.random()*2-1;
        const skid=ctx.createBufferSource();skid.buffer=texture;skid.loop=true;
        squealFilter=ctx.createBiquadFilter();squealFilter.type="bandpass";squealFilter.Q.value=6;
        squeal=ctx.createGain();squeal.gain.value=0;skid.connect(squealFilter).connect(squeal).connect(bus);skid.start();
        for(const [name,data] of Object.entries(RACE_AUDIO)){
          const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
          ctx.decodeAudioData(bytes.buffer).then(buf=>{samples.set(name,buf);if(name==="music")musicBuffer=buf;}).catch(()=>{});
        }
      }
      if(ctx.state==="suspended")ctx.resume().catch(()=>{});
    }
    function play(name,volume=.6){
      const b=samples.get(name);
      if(!b)return;
      const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=b;g.gain.value=volume;s.connect(g).connect(bus);s.start();
    }
    function tone(frequency,seconds=.13){
      if(!ctx)return;
      const o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime;o.type="sine";o.frequency.value=frequency;
      g.gain.setValueAtTime(.001,t);g.gain.linearRampToValueAtTime(.3,t+.013);g.gain.exponentialRampToValueAtTime(.001,t+seconds);
      o.connect(g).connect(bus);o.start(t);o.stop(t+seconds);
    }
    function tick(c,active){
      if(!ctx)return;
      const t=ctx.currentTime;
      engine.frequency.setTargetAtTime(36+c.speed*2.7+(c.boost?30:0),t,.08);
      filter.frequency.setTargetAtTime(110+c.speed*11,t,.13);
      engineGain.gain.setTargetAtTime(active?.06+c.speed*.0014:0,t,.1);
      squealFilter.frequency.setTargetAtTime(620+c.speed*19+Math.abs(c.steer)*260,t,.07);
      squeal.gain.setTargetAtTime(active&&c.drift&&!c.air?.11+c.speed*.003:0,t,.095);
      if(active && musicBuffer && !music){
        music=ctx.createBufferSource();music.buffer=musicBuffer;music.loop=true;
        const g=ctx.createGain();g.gain.value=.13;music.connect(g).connect(bus);music.start();
      }else if(!active && music){music.stop();music=null;}
    }
    function toggle(){
      unlock();muted=!muted;el.sound.textContent=muted?"×":"♫";
      el.sound.title=muted?"Unmute audio":"Mute audio";el.sound.setAttribute("aria-label",el.sound.title);
      if(ctx)bus.gain.setTargetAtTime(muted?0:.36,ctx.currentTime,.05);
    }
    return {unlock,play,tone,tick,toggle};
  })();
  const SVG="http://www.w3.org/2000/svg";
  function svg(tag,attrs){const node=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);return node;}
  function project(p){return [153+p.x*.72,162-p.z*.59];}
  const loop=Array.from({length:140},(_,i)=>project(R.sample(i*R.LENGTH/140)));
  const path="M"+loop.map(p=>p.map(n=>n.toFixed(1)).join(",")).join("L")+"Z";
  el.map.append(svg("path",{d:path,class:"outline"}),svg("path",{d:path,class:"route"}));
  const [sx,sy]=loop[0];el.map.append(svg("path",{d:`M${sx-7} ${sy}h14`,class:"line"}));
  const dots=R.CREW.map((_,i)=>svg("circle",{r:i===0?5.6:3.3,class:i===0?"player":"rival"}));
  el.map.append(...dots.slice(1),dots[0]);
  R.CREW.forEach((c,i)=>{
    const b=document.createElement("button");b.style.setProperty("--kart",c.color);b.setAttribute("aria-label",c.name);
    b.textContent=String(i+1).padStart(2,"0");
    b.addEventListener("click",()=>choose(i));el.swatches.append(b);
  });
  function choose(i){
    pick=R.mod(i,R.CREW.length);
    const kart=R.CREW[pick];el["kart-name"].value=kart.name.toUpperCase();
    document.documentElement.style.setProperty("--selection",kart.color);
    [...el.swatches.children].forEach((b,j)=>b.setAttribute("aria-pressed",String(pick===j)));
  }
  choose(0);
  function display(next){
    mode=next;modeTime=0;document.body.dataset.mode=next;
    for(const name of ["title","select","intro","hud","results"])el[name].hidden=name!==(next==="race"?"hud":next);
    if(next==="title")el.start.focus({preventScroll:true});
    if(next==="select")el.race.focus({preventScroll:true});
    if(next==="intro")el.skip.focus({preventScroll:true});
    if(next==="race")document.activeElement?.blur();
    if(next==="results")el.again.focus({preventScroll:true});
  }
  function start(){
    sound.unlock();
    if(!ready)return;
    sound.tone(622);
    display("select");
  }
  function begin(){
    if(!ready)return;
    sound.unlock();sound.tone(830);
    race=R.create(pick);virtual.clear();itemPressed=false;finishAt=Infinity;callTime=0;announce="";display("intro");
  }
  function enterRace(){
    if(mode!=="intro")return;
    sound.tone(325);
    display("race");
  }
  function stamp(s){
    const centiseconds=Math.max(0,Math.floor(s*100));
    return Math.floor(centiseconds/6000)+":"+String(Math.floor(centiseconds/100)%60).padStart(2,"0")+"."+String(centiseconds%100).padStart(2,"0");
  }
  const ordinal=i=>["","ST","ND","RD"][i]||"TH";
  function finish(){
    const c=race.player;
    el["finish-title"].textContent=c.place===1?"WINNER!":c.place<=3?"PODIUM!":"FINISH!";
    el.record.textContent=saveBest(c.finish)?"NEW PERSONAL BEST":"FINAL CLASSIFICATION";
    el.splits.replaceChildren();
    c.lapTimes.concat(c.finish).forEach((t,i)=>{
      const name=document.createElement("dt"),time=document.createElement("dd");
      name.textContent=i===R.LAPS?"TOTAL":"LAP 0"+(i+1);time.textContent=stamp(t);el.splits.append(name,time);
    });
    el.leaderboard.replaceChildren(...race.cars.slice().sort((a,b)=>a.place-b.place).map(car=>{
      const row=document.createElement("li"),position=document.createElement("b"),name=document.createElement("span"),time=document.createElement("time");
      row.style.setProperty("--kart",R.CREW[car.skin].color);row.classList.toggle("you",car.id===0);
      position.textContent=String(car.place).padStart(2,"0");name.textContent=R.CREW[car.skin].name;time.textContent=stamp(car.finish);
      const chip=document.createElement("i");chip.setAttribute("aria-hidden","true");
      row.append(position,chip,name,time);return row;
    }));
    sound.play("go");display("results");
  }
  const bound={start,race:begin,skip:enterRace,again:begin,back:()=>display("select"),sound:sound.toggle};
  for(const [key,fn] of Object.entries(bound))el[key].addEventListener("click",fn);
  const eventCalls={item:"ITEM GET",hit:"SPUN OUT!",coin:null,jump:"TAKE FLIGHT",trick:"AIR TRICK"};
  function events(){
    for(const e of race.events){
      if(e.id!==0)continue;
      if(e.type==="count"){sound.tone(325+Math.max(0,2-e.value)*72);continue;}
      if(e.type==="go"){sound.tone(655,.32);sound.play("go",.36);continue;}
      if(e.type==="spark"){sound.tone(410+e.value*168,.08);continue;}
      if(e.type==="finish"){finishAt=modeTime;announce="FINISH!";callTime=1.35;sound.tone(830,.4);continue;}
      const message=e.type==="turbo"?["","MINI-TURBO","SUPER MINI-TURBO","ULTRA MINI-TURBO"][e.value]:
        e.type==="lap"?(e.value===R.LAPS?"FINAL LAP!":"LAP "+e.value):e.type==="use"?R.ITEMS[e.value].label:eventCalls[e.type];
      if(message){announce=message;callTime=e.type==="lap"?1.65:.95;}
      if(e.type==="coin")sound.play("coin",.32);
      if(e.type==="item")sound.play("item",.48);
      if(e.type==="turbo"||e.type==="use"&&e.value===2)sound.play("boost",.53);
      else if(e.type==="use")sound.play("item",.62);
      if(e.type==="hit")sound.play("hit",.64);
      if(e.type==="hop"||e.type==="trick")sound.play("drift",.13);
    }
  }
  function hud(){
    const c=race.player,n=race.phase==="countdown"?Math.max(1,Math.ceil(R.COUNTDOWN-race.time)):race.clock<.78?"GO!":"";
    assign(el.countdown,String(n));el.countdown.classList.toggle("is-go",n==="GO!");el.countdown.dataset.show=String(!!n);
    assign(el.rank,String(c.place));assign(el.ordinal,ordinal(c.place));
    assign(el.lap,String(c.lap));assign(el.count,String(c.money).padStart(2,"0"));assign(el.clock,stamp(c.finish??race.clock));
    assign(el.callout,callTime>0?announce:"");
    el["item-frame"].classList.toggle("filled",c.item!==null);
    const icon=c.item===null?null:R.ITEMS[c.roll>0?Math.floor(c.roll*19)%R.ITEMS.length:c.item];
    if(icon && el.item.dataset.art!==String(icon.art)){
      el.item.dataset.art=String(icon.art);el.item.src=art["items-"+icon.art];el.item.alt=icon.label;
    }
    if(!icon)el.item.alt="";
    el.item.hidden=!icon;el["item-empty"].hidden=!!icon;
    el["item-key"].textContent=lastInput==="gamepad"?"X":lastInput==="touch"?"TAP":"X";
    document.body.classList.toggle("boosting",c.boost>0);
    for(const car of race.cars){
      const [x,y]=project(R.sample(car.s));const dot=dots[car.id];
      dot.setAttribute("cx",x);dot.setAttribute("cy",y);dot.style.fill=R.CREW[car.skin].color;
    }
  }
  function assign(node,value){if(node.textContent!==value)node.textContent=value;}
  function checkPad(){
    let pad;
    try{pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean);}catch{}
    if(!pad){padButtons=[];return {};}
    const held=i=>!!pad.buttons[i]?.pressed;
    const ax=Math.abs(pad.axes[0]||0)>.22?pad.axes[0]:0;
    const left=held(14)||ax<-.5,right=held(15)||ax>.5;
    const ns=[held(0),held(9),left,right,held(1)];
    const press=i=>ns[i]&&!padButtons[i];
    if(ns.some(Boolean)||held(7)||held(2)||held(5)){lastInput="gamepad";sound.unlock();}
    if(mode==="title"&&(press(0)||press(1)))start();
    else if(mode==="select"){
      if(press(2))choose(pick-1);
      if(press(3))choose(pick+1);
      if(press(4))display("title");
      else if(press(0)||press(1))begin();
    }else if(mode==="intro"&&(press(0)||press(1)))enterRace();
    else if(mode==="results"){
      if(press(4))display("select");
      else if(press(0)||press(1))begin();
    }
    padButtons=ns;
    return {go:held(7)||held(0),brake:held(6)||held(1),drift:held(5)||held(4),use:held(2)||held(3),
      steer:held(14)?-1:held(15)?1:ax};
  }
  window.addEventListener("keydown",e=>{
    if(e.altKey||e.ctrlKey||e.metaKey)return;
    lastInput="keyboard";sound.unlock();
    const input=keymap[e.code];
    if(mode==="race"&&input){
      e.preventDefault();keys.add(e.code);
      if(input==="use"&&!e.repeat)itemPressed=true;
      return;
    }
    if(mode==="select"&&(input==="left"||input==="right")){
      e.preventDefault();if(!e.repeat)choose(pick+(input==="left"?-1:1));
    }else if(!e.repeat&&e.code==="Escape"){
      if(mode==="select")display("title");
      else if(mode==="intro")enterRace();
      else if(mode==="results")display("select");
    }else if(!e.repeat&&mode==="title"&&input&&!e.target.closest("button")){e.preventDefault();start();}
    else if(!e.repeat&&e.code==="KeyM")sound.toggle();
  });
  window.addEventListener("keyup",e=>keys.delete(e.code));
  window.addEventListener("blur",()=>{keys.clear();virtual.clear();itemPressed=false;previous=null;});
  for(const b of el.touch.querySelectorAll("button")){
    b.addEventListener("pointerdown",e=>{
      e.preventDefault();b.setPointerCapture(e.pointerId);touchSeen=true;lastInput="touch";
      sound.unlock();virtual.set(e.pointerId,b.dataset.input);b.classList.add("active");
      if(b.dataset.input==="use")itemPressed=true;
    });
    for(const type of ["pointerup","pointercancel","lostpointercapture"])b.addEventListener(type,e=>{
      virtual.delete(e.pointerId);b.classList.toggle("active",[...virtual.values()].includes(b.dataset.input));
    });
  }
  window.addEventListener("pointerdown",e=>{
    if(e.pointerType==="touch"&&!touchSeen){touchSeen=true;document.body.classList.add("has-touch");}
    sound.unlock();
  },{passive:true});
  function read(pad){
    const held=new Set(virtual.values());for(const k of keys)held.add(keymap[k]);
    const use=itemPressed||held.has("use")||pad.use;itemPressed=false;
    return {go:held.has("go")||pad.go,brake:held.has("brake")||pad.brake,drift:held.has("drift")||pad.drift,use,
      steer:(+held.has("right")-+held.has("left"))||(pad.steer||0)};
  }
  function frame(now){
    const dt=Math.min(.05,previous===null?0:(now-previous)/1000);previous=now;
    modeTime+=dt;
    const pad=checkPad();
    if(mode==="intro"&&modeTime>=3.2)enterRace();
    if(mode==="race"){
      R.step(race,read(pad),dt);events();callTime=Math.max(0,callTime-dt);hud();
      if(race.player.finish!==null&&modeTime-finishAt>1.35){
        for(let i=0;i<8&&race.phase!=="complete";i++)R.step(race,{},1/45);
        if(race.phase==="complete")finish();
        else {announce="FINAL TIMES";callTime=.3;}
      }
    }
    sound.tick(race.player,mode==="race");
    track?.draw(race,mode,dt,now/1000,Math.min(1,modeTime/3.2),pick);
    requestAnimationFrame(frame);
  }
  async function boot(){
    try{
      await document.fonts.load('italic 900 100px "Barlow Condensed"').catch(()=>{});
      track=ViceCircuit.create($("world"));await track.ready;
      ready=true;el.start.disabled=false;
    }catch(error){
      console.error(error);el.unavailable.hidden=false;
    }
  }
  el.start.disabled=true;display("title");boot();requestAnimationFrame(frame);
})();
