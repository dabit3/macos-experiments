async (trace) => {
  const rate=44100, fps=60;
  const ctx=new OfflineAudioContext(2,Math.ceil(trace.length*rate/fps),rate);
  const bus=ctx.createDynamicsCompressor();
  bus.threshold.value=-12; bus.ratio.value=4; bus.connect(ctx.destination);
  const tracks=await Promise.all(["nitro","emp","oil","jammer","emp"].map(async name=>
    ctx.decodeAudioData(await (await fetch("assets/audio/"+name+".wav")).arrayBuffer())));
  function tone(when,f1,f2,seconds,level,type="triangle") {
    const osc=ctx.createOscillator(), gain=ctx.createGain();
    osc.type=type;
    osc.frequency.setValueAtTime(f1,when);
    osc.frequency.exponentialRampToValueAtTime(f2,when+seconds);
    gain.gain.setValueAtTime(.0001,when);
    gain.gain.exponentialRampToValueAtTime(level,when+.015);
    gain.gain.exponentialRampToValueAtTime(.0001,when+seconds);
    osc.connect(gain).connect(bus); osc.start(when); osc.stop(when+seconds);
  }
  const motor=ctx.createOscillator(), filter=ctx.createBiquadFilter(), throttle=ctx.createGain();
  motor.type="sawtooth"; filter.frequency.value=205; throttle.gain.value=0;
  motor.connect(filter).connect(throttle).connect(bus); motor.start();
  const cues={
    count:[290,290,.12,.22],go:[480,860,.25,.21],rocket:[475,1020,.42,.18],
    pursuit:[330,825,.29,.25],finalLap:[690,1200,.4,.23],turbo:[345,890,.33,.22],
    charge:[660,960,.12,.17],pad:[455,812,.29,.18],hit:[102,43,.25,.20],
    policeHit:[340,72,.29,.25],roulette:[600,870,.2,.16],podium:[600,920,.45,.20],
    finish:[520,380,.34,.2]
  };
  let firstRace=-1;
  for (let i=0;i<trace.length;i++) {
    const {mode,events,speed,drift}=trace[i], t=i/fps;
    const racing=mode==="race";
    if (racing && firstRace<0) firstRace=t;
    if (!(i%3)) {
      motor.frequency.setTargetAtTime(40+Math.abs(speed)*.19,t,.035);
      throttle.gain.setTargetAtTime(racing ? .07+Math.abs(speed)*.00018 : 0,t,.047);
      if (racing && drift && !(i%12)) tone(t,540+speed,400+speed,.18,.035);
    }
    for (const e of events) {
      if (cues[e.kind]) tone(t,...cues[e.kind]);
      if (e.kind==="pursuit" || e.kind==="podium" || e.kind==="finalLap") tone(t+.12,795,1210,.39,.13);
      if (e.kind==="ability") {
        const sample=ctx.createBufferSource(), gain=ctx.createGain();
        sample.buffer=tracks[e.id]; gain.gain.value=.64;
        sample.connect(gain).connect(bus); sample.start(t);
      }
    }
  }
  const melody=[72,0,75,77,0,75,70,0,68,0,72,75,0,72,67,0,65,0,68,72,0,68,63,0,67,0,70,72,0,75,77,0];
  const bass=[36,36,32,32,29,29,31,31], hz=m=>440*2**((m-69)/12);
  for (let n=0, t=Math.max(.2,firstRace-.8); t<trace.length/fps-.03; n++,t+=.119) {
    const s=n%32, root=hz(bass[Math.floor(s/4)]), note=melody[s];
    if (s%4===0) tone(t,88,38,.14,.3,"sine");
    if (s%8===4) tone(t,245,63,.09,.115);
    if (s%2===0) tone(t,root,root,.19,.135);
    if (note) tone(t,hz(note),hz(note),.17,.09);
  }
  const buffer=await ctx.startRendering(), frames=buffer.length, out=new ArrayBuffer(44+frames*4);
  const view=new DataView(out);
  const label=(offset,s)=>[...s].forEach((c,i)=>view.setUint8(offset+i,c.charCodeAt(0)));
  label(0,"RIFF"); view.setUint32(4,36+frames*4,true); label(8,"WAVE"); label(12,"fmt ");
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,2,true);
  view.setUint32(24,rate,true); view.setUint32(28,rate*4,true); view.setUint16(32,4,true);
  view.setUint16(34,16,true); label(36,"data"); view.setUint32(40,frames*4,true);
  const channels=[buffer.getChannelData(0),buffer.getChannelData(1)];
  for (let f=0;f<frames;f++) for (let c=0;c<2;c++)
    view.setInt16(44+f*4+c*2,Math.max(-1,Math.min(1,channels[c][f]))*32767,true);
  return URL.createObjectURL(new Blob([out],{type:"audio/wav"}));
}
