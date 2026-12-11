(function () {
  "use strict";
  const { create,district,step,nearby,buy,ITEMS,ABILITIES,ROUTE }=Sunset;
  const by=id=>document.getElementById(id);
  const map=district(MAP), initialSeed=0x3889a12;
  const bestKey="sunset-outlaws-best-v1";
  let state=create(map,initialSeed), screen="title", renderer, muted=false, audio, gain;
  let audioSeed=1989, best=0, last=0, queued=false, lastPadAction=false, lastPadRestart=false;
  let lastPadNav=0;
  const keys=new Set(), fingers=new Map(), sounds={};
  const binding={
    ArrowUp:"up",KeyW:"up",ArrowDown:"down",KeyS:"down",ArrowLeft:"left",KeyA:"left",
    ArrowRight:"right",KeyD:"right",Space:"drift",ShiftLeft:"boost",ShiftRight:"boost",
    KeyQ:"ram",KeyE:"pulse",KeyF:"action",KeyR:"restart"
  };
  function storedBest() {
    try { return Math.max(0,Number(localStorage.getItem(bestKey))||0); } catch { return 0; }
  }
  best=storedBest();
  const record=()=>{by("record").textContent="◆   LOCAL BEST   "+(best||"—");};
  record();
  const meters=ABILITIES.map(a=>{
    const el=document.createElement("div");
    el.className="ability";
    el.style.setProperty("--ability",a.color);
    el.innerHTML=`<strong>${a.name}</strong><span>${a.id==="drift"?"Space":a.key}</span><i><b></b></i>`;
    by("abilities").append(el);
    return el.querySelector("b");
  });

  function unlock() {
    const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!Audio) return;
    if(!audio) {
      audio=new Audio();
      gain=audio.createGain();
      gain.gain.value=muted?0:.54;
      gain.connect(audio.destination);
      for(const [id,clip] of Object.entries(globalThis.SUNSET_AUDIO||{})) {
        const data=Uint8Array.from(atob(clip),x=>x.charCodeAt(0));
        audio.decodeAudioData(data.buffer).then(buffer=>{sounds[id]=buffer;}).catch(()=>{});
      }
    }
    if(audio.state==="suspended")audio.resume().catch(()=>{});
  }
  function play(id) {
    if(!sounds[id]||muted||audio.state!=="running")return;
    const source=audio.createBufferSource();
    source.buffer=sounds[id];
    audioSeed=(Math.imul(audioSeed,1664525)+1013904223)>>>0;
    source.playbackRate.value=.94+audioSeed/4294967296*.12;
    source.connect(gain); source.start();
  }
  function text(id,value) {
    const el=by(id);
    if(el.textContent!==value)el.textContent=value;
  }
  function toggle(id,show) { by(id).hidden=!show; }
  function display(next,focus) {
    screen=next;
    for(const name of ["title","guide","shop","result","fatal"])toggle(name,next===name);
    toggle("hud",next==="drive"||next==="shop");
    by("hud").inert=next==="shop";
    by("world").inert=next==="shop";
    if(focus)by(focus).focus({preventScroll:true});
  }
  function release() {
    keys.clear(); queued=false;
    for(const v of fingers.values())v.el.classList.remove("held");
    fingers.clear();
  }
  function start(keepInput=false) {
    if(!renderer)return;
    unlock();
    if(!keepInput)release();
    state=create(map,initialSeed);
    renderer.reset();
    display("drive","world");
  }
  function finish() {
    release();
    best=Math.max(best,storedBest());
    if(state.score>best) {
      best=state.score;
      try { localStorage.setItem(bestKey,String(best)); } catch {}
    }
    record();
    const victory=state.run==="won";
    text("result-label",victory?"03 / 03 • DISTRICT SECURED":"RUN OVER • DEL SOL");
    text("result-title",victory?"The coast is yours.":"Wiped out.");
    text("result-copy",victory?"All three crews are down. The block belongs to Nightshift now.":
      state.hp===0?"Your Outrider is totaled. Upgrade armor or drift to keep your abilities charged.":"The enforcers took the turf. Stay inside the ring to bank hold time.");
    text("result-score",String(state.score));
    text("result-best",String(best));
    display("result","retry");
  }
  function shop() {
    text("shop-cash","BALANCE $"+state.credits+"  •  FITTED TO YOUR OUTRIDER");
    document.querySelectorAll("[data-upgrade]").forEach((el,i)=>{
      const level=state.upgrades[i], price=70+level*50;
      el.disabled=i<2&&(level>=2||state.credits<price);
      el.textContent=i===2?"PAINT / "+["SUNBURST","SEA GLASS","PURPLE DUSK"][state.paint]:
        ["NITRO","ARMOR"][i]+" MK"+(level+1)+(level===2?" / MAX":" / $"+price);
    });
  }
  function closeShop() {
    state.garage=false;
    release();
    display("drive","world");
  }
  function focusShop(direction, from=document.activeElement) {
    const options=[...by("shop").querySelectorAll("button")];
    const index=options.indexOf(from);
    const start=index<0?(direction>0?-1:0):index;
    for(let offset=1;offset<=options.length;offset++){
      const next=options[(start+direction*offset+options.length)%options.length];
      if(!next.disabled){next.focus();return;}
    }
  }
  by("play").disabled=true;
  by("play").addEventListener("click",()=>start());
  by("help").addEventListener("click",()=>display("guide","back"));
  by("back").addEventListener("click",()=>display("title","play"));
  by("restart").addEventListener("click",()=>start());
  by("retry").addEventListener("click",()=>start());
  by("to-title").addEventListener("click",()=>display("title","play"));
  by("leave").addEventListener("click",closeShop);
  by("mute").addEventListener("click",()=>{
    muted=!muted; if(gain)gain.gain.value=muted?0:.54;
    by("mute").setAttribute("aria-label",muted?"Unmute audio":"Mute audio");
    text("mute",muted?"×":"♪");
  });
  document.querySelectorAll("[data-upgrade]").forEach(el=>el.addEventListener("click",()=>{
    const focused=document.activeElement===el;
    if(buy(state,Number(el.dataset.upgrade))){
      shop();
      dash();
      if(focused&&el.disabled)focusShop(1,el);
    }
  }));
  document.querySelectorAll("[data-control]").forEach(el=>{
    el.addEventListener("pointerdown",e=>{
      if(screen!=="drive")return;
      e.preventDefault();
      unlock();
      el.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId,{el,key:el.dataset.control});
      el.classList.add("held");
      if(el.dataset.control==="action")queued=true;
    });
    const up=e=>{
      const finger=fingers.get(e.pointerId);
      fingers.delete(e.pointerId);
      if(finger&&![...fingers.values()].some(f=>f.el===el))el.classList.remove("held");
    };
    for(const event of ["pointerup","pointercancel","lostpointercapture"])el.addEventListener(event,up);
  });
  window.addEventListener("pointerdown",unlock,{passive:true});
  window.addEventListener("keydown",e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    const key=binding[e.code];
    if(!key)return;
    if(key==="drift"&&screen!=="drive"&&
       (screen!=="title"||document.activeElement instanceof HTMLButtonElement))return;
    e.preventDefault();
    if(screen==="guide"||screen==="fatal")return;
    if(screen==="shop"&&!["action","restart"].includes(key))return;
    if(e.repeat)return;
    if(screen==="title"||screen==="result"){
      if(!renderer)return;
      keys.add(e.code);
      start(true);
      return;
    }
    if(key==="restart"){start();return;}
    if(screen==="shop"){closeShop();return;}
    keys.add(e.code);
    if(key==="action")queued=true;
  });
  window.addEventListener("keyup",e=>keys.delete(e.code));
  window.addEventListener("blur",release);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)release();});
  window.addEventListener("resize",()=>renderer?.resize());
  by("world").addEventListener("webglcontextlost",e=>{
    e.preventDefault(); text("fatal-message","Graphics context was lost. Reload the page to start again."); display("fatal");
  });

  function read() {
    const held=new Set([...keys].map(k=>binding[k]));
    for(const f of fingers.values())held.add(f.key);
    const pad=Array.from(navigator.getGamepads?.()??[]).find(Boolean);
    const button=i=>!!pad?.buttons[i]?.pressed;
    const axis=i=>Math.abs(pad?.axes[i]??0)>.19?pad.axes[i]:0;
    const action=button(0), restart=button(9), actionEdge=action&&!lastPadAction;
    const nav=button(12)||axis(1)<-.55?-1:button(13)||axis(1)>.55?1:0;
    if(renderer&&restart&&!lastPadRestart&&screen!=="guide"&&screen!=="fatal")start();
    else if(actionEdge&&(screen==="title"||screen==="result"))start();
    else if(screen==="shop"){
      if(nav&&nav!==lastPadNav)focusShop(nav);
      if(actionEdge&&by("shop").contains(document.activeElement))document.activeElement.click();
    }
    else if(actionEdge)queued=true;
    lastPadAction=action; lastPadRestart=restart; lastPadNav=nav;
    const d=(key,btn)=>Number(held.has(key)||button(btn));
    return {x:d("right",15)-d("left",14)+axis(0),y:d("down",13)-d("up",12)+axis(1),
      drift:held.has("drift")||button(4),boost:held.has("boost")||button(7),
      ram:held.has("ram")||button(5),pulse:held.has("pulse")||button(2),action:queued};
  }
  function dash() {
    text("speed",String(Math.round(Math.hypot(state.p.vx,state.p.vy)*.65)).padStart(3,"0"));
    by("armor").style.width=(100*state.hp/(100+25*state.upgrades[1]))+"%";
    by("charge").style.width=state.energy+"%";
    text("cash","$"+state.credits);
    text("turf",Object.keys(state.done).length+" / 3 TURF");
    const a=state.active, close=nearby(state);
    text("mission-type",a?"LIVE CONTRACT  •  "+Math.ceil(a.time)+"S":close?"IN RANGE • DEL SOL":"FREE ROAM  •  DEL SOL");
    text("mission-text",a?ITEMS[a.kind].name:close?ITEMS[close].name:"Find a contract");
    text("mission-detail",a?(a.kind==="sprint"?(a.gate+1)+" / "+ROUTE.length+" checkpoints":
      a.kind==="convoy"?state.enemies.length+" rivals still running":Math.min(10,a.hold).toFixed(1)+" / 10 s inside turf"):
      close?ITEMS[close].desc:"Drive to a marker and interact");
    text("alert",state.notice?.end>state.time?state.notice.text:"");
    const prompt=close?"F / A / USE  —  "+(close==="garage"?"ENTER GARAGE":"START CONTRACT"):"";
    const current=by("nearby");
    if(current.textContent!==prompt){
      current.replaceChildren();
      if(prompt){const span=document.createElement("span");span.textContent=prompt; current.append(span);}
    }
    meters.forEach((el,i)=>{
      el.style.width=(state.energy<ABILITIES[i].cost?0:100*(1-state.cooldown[i]/ABILITIES[i].cd))+"%";
    });
  }
  function frame(now) {
    const dt=Math.min(1/30,(now-(last||now))/1000);
    last=now;
    const input=read();
    if(screen==="drive"){
      step(state,input,dt);
      queued=false;
      for(const event of state.events)play(event);
      state.events.length=0;
      dash();
      if(state.garage){
        release(); shop(); display("shop"); focusShop(1);
      } else if(state.run!=="live")finish();
    }
    if(renderer&&screen!=="title"&&screen!=="guide"&&screen!=="fatal")renderer.render(state,dt);
    requestAnimationFrame(frame);
  }
  if(!map.zones.spawn) {
    text("fatal-message","The district file is missing or invalid.");display("fatal");
    return;
  }
  SunsetRender.create(by("world"),by("ink"),by("map")).then(value=>{
    renderer=value;
    by("play").disabled=false;
    if(screen==="title"&&document.activeElement===document.body)by("play").focus({preventScroll:true});
    requestAnimationFrame(frame);
  }).catch(err=>{
    text("fatal-message",err.message);display("fatal");
  });
})();
