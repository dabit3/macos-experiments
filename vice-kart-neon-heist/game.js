(() => {
  "use strict";
  const { Race, track, abilities } = Vice;
  const $ = id => document.getElementById(id);
  const race = new Race();
  const keys = new Set(), held = new Map();
  const buttons = [...document.querySelectorAll("[data-drive]")];
  const map = $("map"), pen = map.getContext("2d");
  const outline = new Path2D();
  const sx = (map.width-12)/track.width, sy = (map.height-12)/track.height;
  track.route.forEach(([x,y],i) => outline[i ? "lineTo" : "moveTo"](x*sx+6,y*sy+6));
  outline.closePath();
  const storage = {
    get(key) { try { return localStorage.getItem("vice-kart-v2-"+key); } catch { return null; } },
    set(key,value) { try { localStorage.setItem("vice-kart-v2-"+key,value); } catch { /* Optional. */ } }
  };
  const soundButton = $("sound"), play = $("play");
  const movement = ["KeyW","KeyA","KeyS","KeyD","ArrowUp","ArrowLeft","ArrowDown","ArrowRight","Space"];
  const PLAY_STEP = 1/90;
  let renderer, loaded = false, previous = 0, elapsed = 0, hudTick = 0;
  let messageUntil = 0, dispatchUntil = 0, lastCount = -1, lastItem = "", lastPlace = 0, lastLap = 0;
  let mode = "title";
  let audio, master, engine, engineGain, squeal, squealGain, loopTime = 0, bar = 0, clips = [];
  let muted = storage.get("mute") === "1", padItem = false, padPause = false;
  const melodies = [72,0,75,77,0,75,70,0,68,0,72,75,0,72,67,0,
                    65,0,68,72,0,68,63,0,67,0,70,72,0,75,77,0];
  const bass = [36,36,32,32,29,29,31,31];
  const timeLabel = t => `${Math.floor(t/60)}:${(t%60).toFixed(2).padStart(5,"0")}`;
  const suffix = n => (["","st","nd","rd"][n] || "th");
  const audioPaths = ["nitro","emp","oil","jammer","emp"];
  const options = new URLSearchParams(location.search);
  const capturing = options.get("capture")==="1";
  let capturedEvents = [];
  function setMode(value) {
    mode = value;
    document.body.dataset.mode = mode;
  }
  function playTone(type,from,to,duration,level,when,cutoff) {
    if (!audio || muted) return;
    const o=audio.createOscillator(), g=audio.createGain();
    o.type=type;
    o.frequency.setValueAtTime(Math.max(from,1),when);
    o.frequency.exponentialRampToValueAtTime(Math.max(to,1),when+duration);
    g.gain.setValueAtTime(.001,when);
    g.gain.exponentialRampToValueAtTime(Math.max(.0011,level),when+.012);
    g.gain.exponentialRampToValueAtTime(.001,when+duration);
    if (cutoff) {
      const f=audio.createBiquadFilter();
      f.frequency.value=cutoff; f.type="lowpass";
      o.connect(f).connect(g);
    } else o.connect(g);
    g.connect(master);
    o.start(when); o.stop(when+duration+.018);
  }
  function wakeAudio() {
    try {
      if (!audio) {
        audio=new AudioContext();
        master=audio.createGain(); master.gain.value=muted ? 0 : .57; master.connect(audio.destination);
        const sustain=(type, cutoff) => {
          const o=audio.createOscillator(), f=audio.createBiquadFilter(), g=audio.createGain();
          o.type=type; f.frequency.value=cutoff; g.gain.value=0;
          o.connect(f).connect(g).connect(master); o.start();
          return [o,g.gain];
        };
        [engine,engineGain]=sustain("sawtooth",215);
        [squeal,squealGain]=sustain("triangle",1510);
        clips=audioPaths.map(name => new Audio("assets/audio/"+name+".wav"));
        for (const clip of clips) audio.createMediaElementSource(clip).connect(master);
      }
      audio.resume().catch(()=>{});
    } catch { /* Game remains playable without audio. */ }
  }
  function soundSync() {
    soundButton.setAttribute("aria-pressed",String(!muted));
    soundButton.textContent=muted ? "♪" : "♫";
    if (master) master.gain.setTargetAtTime(muted ? 0 : .57,audio.currentTime,.035);
  }
  function soundFrame(active) {
    if (!audio || !engine) return;
    const now=audio.currentTime, speed=Math.abs(race.player.speed);
    engine.frequency.setTargetAtTime(37+speed*.22+(race.boost>0 ? 16 : 0),now,.07);
    engineGain.setTargetAtTime(active ? .051+speed*.00017 : 0,now,.1);
    squeal.frequency.setTargetAtTime(385+speed*1.2+22*Math.sin(race.t*30),now,.04);
    squealGain.setTargetAtTime(active && race.driftSide ? .034+race.tier*.012 : 0,now,.045);
    if (!active || muted) { loopTime=0; return; }
    if (loopTime < now-.25) loopTime=now+.012;
    while (loopTime < now+.29) {
      const step=bar%32, note=melodies[step], root=bass[Math.floor(step/4)];
      const hz = midi => 440*Math.pow(2,(midi-69)/12);
      if (step%4===0) playTone("sine",84,37,.145,.29,loopTime);
      if (step%8===4) playTone("triangle",222,49,.095,.11,loopTime);
      if (step%2===0) playTone("square",hz(root),hz(root),.18,.115,loopTime,335);
      if (note) {
        playTone("triangle",hz(note),hz(note)*.998,.19,.062,loopTime,1900);
        playTone("sine",hz(note),hz(note),.28,.024,loopTime+.073);
      }
      loopTime += race.lap===3 ? .114 : .122;
      bar++;
    }
  }
  function feedback(text,duration=1,tone="gold") {
    const node=$("callout");
    node.textContent=text;
    node.dataset.tone=tone;
    node.classList.remove("flash");
    if (text) { void node.offsetWidth; node.classList.add("flash"); }
    messageUntil=race.t+duration;
  }
  function readEvents() {
    const motifs={
      count:[272,272,.11,.16],go:[480,800,.26,.25],rocket:[480,960,.4,.19],
      turbo:[410,910,.3,.2],pad:[430,760,.26,.18],roulette:[580,740,.14,.10],
      item:[538,902,.17,.13],lap:[460,680,.24,.13],finalLap:[690,1300,.48,.20],
      charge:[650,820,.15,.11],hit:[112,43,.2,.18],policeHit:[340,84,.27,.23],
      pursuit:[490,715,.32,.15],recovery:[510,350,.2,.12],splash:[170,42,.23,.18],
      podium:[655,910,.42,.19],finish:[440,350,.37,.13]
    };
    capturedEvents = race.events.splice(0);
    for (const e of capturedEvents) {
      if (motifs[e.kind] && audio) {
        const [from,to,duration,volume] = motifs[e.kind];
        playTone("triangle",from+(e.kind==="charge" ? e.id*135 : 0),to,duration,volume,audio.currentTime);
        if (e.kind==="finalLap" || e.kind==="podium" || e.kind==="pursuit") {
          playTone("triangle",to,to*1.25,.37,.14,audio.currentTime+.09);
          playTone("triangle",to*1.5,to*1.5,.55,.1,audio.currentTime+.18);
        }
      }
      if (e.kind==="ability") {
        const clip=clips[e.id];
        if (clip && !muted) {
          clip.currentTime=0; clip.volume=.75; clip.play().catch(()=>{});
        }
        feedback(abilities[e.id].name,1,"cyan");
      }
      if (e.kind==="go") feedback("GO!",.68);
      if (e.kind==="rocket") feedback("Rocket start!",.86,"cyan");
      if (e.kind==="turbo") feedback("Mini-turbo!",.78,"cyan");
      if (e.kind==="finalLap") feedback("Final lap!",1.65,"pink");
      if (e.kind==="pursuit") {
        $("dispatch").classList.add("inbound");
        dispatchUntil=race.t+2.65;
      }
      if (e.kind==="policeHit") feedback("Roadblock!",.86,"pink");
    }
  }
  function miniMap() {
    pen.clearRect(0,0,map.width,map.height);
    pen.lineJoin="round"; pen.lineWidth=14; pen.strokeStyle="#160f27d4"; pen.stroke(outline);
    pen.lineWidth=6; pen.strokeStyle="#ffdfad"; pen.stroke(outline);
    const dot=(car,r,color)=>{
      pen.beginPath(); pen.arc(car.x*sx+6,car.y*sy+6,r,0,Math.PI*2);
      pen.fillStyle=color; pen.fill(); pen.lineWidth=1.6; pen.strokeStyle="#251731"; pen.stroke();
    };
    for (const rival of race.rivals) dot(rival,4,rival.color);
    for (const car of race.police) dot(car,4,"#6ba4ff");
    dot(race.player,6,"#81ffec");
  }
  function updateHUD() {
    if (lastPlace!==race.position) {
      lastPlace=race.position;
      const place=$("place");
      place.innerHTML=`${lastPlace}<sup>${suffix(lastPlace)}</sup>`;
      place.toggleAttribute("data-podium",lastPlace<=3);
      if (lastCount>=0) {
        place.classList.remove("shift");
        void place.offsetWidth;
        place.classList.add("shift");
      }
    }
    const lap=Math.min(race.lap,3);
    if (lastLap!==lap) {
      lastLap=lap;
      const node=$("lap");
      node.textContent=lap;
      node.parentElement.classList.remove("advance");
      void node.offsetWidth;
      node.parentElement.classList.add("advance");
    }
    $("race-time").textContent=timeLabel(race.t);
    const heat=Math.min(5,Math.ceil(race.heat/20));
    $("wanted").textContent="★ ".repeat(heat)+"☆ ".repeat(5-heat);
    $("wanted").style.color=race.jam>0 ? "#88ffee" : "";
    const speed=Math.round(Math.abs(race.player.speed)*.64);
    $("speed").textContent=String(speed).padStart(3,"0");
    $("speed-arc").style.strokeDasharray=`${Math.min(100,speed/3.25)} 100`;
    $("speed-hud").dataset.boost=String(race.boost>0);
    const rolling=race.roll>0, icon=rolling ? Math.floor(race.roll*18)%5 : race.item;
    const item=rolling ? "roll" : icon<0 ? "empty" : "ready";
    const state=item+icon;
    if (lastItem!==state) {
      lastItem=state;
      $("item").dataset.state=item;
      $("item-icon").style.backgroundPosition=`${Math.max(0,icon)%3*50}% ${icon>=3 ? 100 : 0}%`;
      $("item-label").textContent=rolling || icon<0 ? "" : abilities[icon].name;
      $("touch-item").toggleAttribute("data-ready",item==="ready");
    }
    if (race.countdown>0) {
      const count=Math.ceil(race.countdown);
      if (count!==lastCount) { lastCount=count; feedback(String(count),1); }
    } else if (race.t>messageUntil && $("callout").textContent) feedback("");
    if (dispatchUntil && race.t>=dispatchUntil) {
      dispatchUntil=0;
      $("dispatch").classList.remove("inbound");
    }
    miniMap();
  }
  function clear() {
    keys.clear(); held.clear();
    for (const button of buttons) delete button.dataset.held;
  }
  function start() {
    if (!loaded) return;
    if (!capturing) wakeAudio();
    for (const clip of clips) { clip.pause(); clip.currentTime=0; }
    clear();
    const seed=Number(options.get("seed")) || (capturing ? 832 : 0);
    race.reset(seed || Date.now());
    renderer.reset();
    previous=elapsed=hudTick=lastPlace=lastLap=dispatchUntil=0;
    $("dispatch").classList.remove("inbound");
    lastCount=-1; lastItem="";
    setMode("race");
    feedback("");
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }
  function title() {
    clear();
    setMode("title");
    play.focus();
  }
  function pause() {
    if (mode==="pause") {
      previous=elapsed=0;
      setMode("race");
      $("resume").blur();
    } else if (mode==="race") {
      clear();
      setMode("pause");
      $("resume").focus();
    }
  }
  function results() {
    const best=Number(storage.get("best")) || Infinity;
    const improved=race.finishTime<best;
    if (improved && !capturing) storage.set("best",race.finishTime);
    $("result").textContent=race.position===1 ? "Clean getaway" : race.position<=3 ? "On the podium" : "Finish";
    $("record").textContent=`${race.position}${suffix(race.position)} place • ${timeLabel(race.finishTime)}`+
      (improved ? " • Personal best" : "");
    $("podium").replaceChildren(...race.standings.slice(0,3).map(row=>{
      const tile=document.createElement("div"), n=document.createElement("b"), driver=document.createElement("span");
      tile.className="pole"; tile.style.setProperty("--driver",row.color);
      driver.className="driver"; driver.style.backgroundPosition=`${row.skin%2*100}% ${row.skin>=2 ? 100 : 0}%`;
      n.textContent=row.position; tile.append(n,row.name,driver); return tile;
    }));
    $("standings").replaceChildren(...race.standings.map((row,i)=>{
      const li=document.createElement("li"), rank=document.createElement("strong"), time=document.createElement("time"),
        portrait=document.createElement("span"), name=document.createElement("b");
      rank.textContent=row.position;
      time.textContent=(row.estimated ? "≈ " : "")+timeLabel(row.time);
      if (row.estimated) time.title="Estimated finish time";
      portrait.className="driver";
      portrait.style.backgroundPosition=`${row.skin%2*100}% ${row.skin>=2 ? 100 : 0}%`;
      portrait.setAttribute("aria-hidden","true");
      name.textContent=row.name;
      li.style.setProperty("--driver",row.color);
      li.style.setProperty("--order",i);
      if (row.name==="You") li.className="you";
      li.append(rank,portrait,name,time);
      return li;
    }));
    clear(); setMode("results");
    $("result").focus({preventScroll:true});
  }
  function getInput() {
    const key=(...names)=>names.some(name=>keys.has(name));
    const touched=name=>[...held.values()].includes(name);
    const pad=navigator.getGamepads?.()[0];
    const pressed=i=>!!pad?.buttons[i]?.pressed;
    if (pressed(9) && !padPause) pause();
    padPause=pressed(9);
    if (pressed(5) && !padItem) race.use();
    padItem=pressed(5);
    const steer=pad?.axes[0] || 0;
    return {
      go:key("KeyW","ArrowUp") || touched("go") || pressed(0) || pressed(7),
      back:key("KeyS","ArrowDown") || touched("back") || pressed(1),
      drift:key("Space") || touched("drift") || pressed(4),
      turn:Number(key("KeyD","ArrowRight") || touched("right"))-
        Number(key("KeyA","ArrowLeft") || touched("left")) || (Math.abs(steer)>.16 ? steer : 0)
    };
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const dt=previous ? Math.min(.1,(now-previous)/1000) : 0;
    previous=now;
    if (mode!=="race") { soundFrame(false); return; }
    const input=getInput();
    if (mode!=="race") return;
    elapsed+=dt;
    while (elapsed>=PLAY_STEP) { race.update(PLAY_STEP,input); elapsed-=PLAY_STEP; }
    hudTick-=dt;
    present(dt,hudTick<=0);
    if (hudTick<=0) hudTick=.033;
  }
  function present(dt,hud) {
    readEvents();
    renderer.render(race,dt);
    soundFrame(race.mode==="race");
    if (hud) updateHUD();
    if (race.mode==="results") results();
  }
  function captureControls() {
    const dt=1/60, origins=new WeakMap();
    const idle={go:false,turn:0,back:false,drift:false,item:false};
    let tick=0;
    globalThis.ViceFilm={
      step(startRace=false) {
        if (startRace) start();
        let events=[];
        if (mode==="race") {
          const p=race.player;
          const aim=Vice.onRoute(race.near.s+45+Math.max(p.speed,0)*.14);
          const angle=Math.atan2(aim.y-p.y,aim.x-p.x)-p.angle;
          const heading=Math.atan2(Math.sin(angle),Math.cos(angle));
          const go=race.countdown<=1;
          const drift=race.t>4.6 && race.t<5.35 && p.speed>125;
          race.update(dt,{...idle,go,drift,turn:Math.max(-1,Math.min(1,heading*5)),
            item:race.item>=0});
          present(dt,true);
          events=capturedEvents;
        }
        for (const animation of document.getAnimations()) {
          if (!origins.has(animation)) { animation.pause(); origins.set(animation,tick); }
          animation.currentTime=(tick-origins.get(animation))*1000*dt;
        }
        tick++;
        return {mode,events,speed:race.player.speed,drift:!!race.driftSide,lap:race.lap};
      }
    };
  }
  window.addEventListener("keydown",event=>{
    if (event.code==="Escape" && !event.repeat) {
      if (mode==="help") title();
      else if (mode==="pause" || mode==="race") pause();
      return;
    }
    if (mode!=="race") return;
    if (movement.includes(event.code)) { keys.add(event.code); event.preventDefault(); }
    if (event.repeat) return;
    if (event.code==="KeyE") race.use();
    if (event.code==="KeyR") start();
    if (event.code==="KeyC") race.recover();
  });
  window.addEventListener("keyup",event=>keys.delete(event.code));
  window.addEventListener("blur",clear);
  document.addEventListener("visibilitychange",()=>{ previous=elapsed=0; clear(); });
  for (const button of buttons) {
    button.addEventListener("pointerdown",event=>{
      event.preventDefault(); button.setPointerCapture(event.pointerId);
      held.set(event.pointerId,button.dataset.drive); button.dataset.held="";
    });
    for (const name of ["pointerup","pointercancel","lostpointercapture"]) button.addEventListener(name,event=>{
      held.delete(event.pointerId);
      if (![...held.values()].includes(button.dataset.drive)) delete button.dataset.held;
    });
  }
  for (const id of ["item","touch-item"]) $(id).addEventListener("click",()=>race.use());
  for (const id of ["play","restart","retry"]) $(id).addEventListener("click",start);
  for (const id of ["guide-back","home","quit"]) $(id).addEventListener("click",title);
  for (const id of ["pause","resume"]) $(id).addEventListener("click",pause);
  $("recover").addEventListener("click",()=>{ race.recover(); pause(); });
  $("guide").addEventListener("click",()=>{ setMode("help"); $("guide-back").focus(); });
  soundButton.addEventListener("click",()=>{
    muted=!muted; storage.set("mute",muted ? "1" : "0");
    if (!muted) wakeAudio();
    soundSync();
  });
  soundSync();
  (async()=>{
    try {
      renderer=new ViceRenderer($("world"),$("ink"));
      await renderer.ready;
      loaded=true; play.disabled=false; play.firstElementChild.textContent="Race";
      if (capturing) captureControls();
      else requestAnimationFrame(frame);
    } catch (error) {
      $("error").hidden=false;
      $("error").textContent=error.message;
      play.firstElementChild.textContent="Unavailable";
    }
  })();
})();
