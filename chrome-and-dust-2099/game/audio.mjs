import {seeded} from './arena.mjs';

export function createAudio(context, resolve) {
  const bank=new Map(), rng=seeded(2107);
  const master=context.createDynamicsCompressor();
  master.threshold.value=-19;
  master.ratio.value=4;
  master.connect(context.destination);
  const bus=context.createGain();
  bus.gain.value=.65;bus.connect(master);
  const ambience=context.createGain();
  ambience.gain.value=.001;ambience.connect(master);

  const noise=context.createBuffer(1,context.sampleRate*2,context.sampleRate);
  const data=noise.getChannelData(0);
  let low=0;
  for(let i=0;i<data.length;i++) {
    low=(low+(rng()*2-1)*.24)/1.24;
    data[i]=low;
  }
  const wind=context.createBufferSource(), windFilter=context.createBiquadFilter();
  wind.buffer=noise;wind.loop=true;
  windFilter.frequency.value=240;
  wind.connect(windFilter).connect(ambience);
  wind.start();
  for(const hz of [47.4,71.7,94.9]) {
    const drone=context.createOscillator(), level=context.createGain();
    drone.frequency.value=hz;level.gain.value=.12;
    drone.connect(level).connect(ambience);
    drone.start();
  }

  for(const name of ['revolver','scattergun','plasma','visor']) {
    fetch(resolve('audio/'+name+'.wav')).then(response=>response.arrayBuffer())
      .then(data=>context.decodeAudioData(data)).then(buffer=>bank.set(name,buffer)).catch(()=>{});
  }

  function layer(buffer,speed,gain,duration,filter,location) {
    const source=context.createBufferSource(), level=context.createGain();
    const now=context.currentTime;
    source.buffer=buffer;source.playbackRate.value=speed;
    level.gain.setValueAtTime(gain,now);
    if(duration) {
      level.gain.exponentialRampToValueAtTime(.001,now+duration);
    }
    if(filter) {
      const eq=context.createBiquadFilter();
      eq.type='bandpass';eq.frequency.value=filter;eq.Q.value=.7;
      source.connect(eq).connect(level);
    } else source.connect(level);
    if(location) {
      const pan=context.createStereoPanner();
      pan.pan.value=location;level.connect(pan).connect(bus);
    } else level.connect(bus);
    source.start();
    if(duration) source.stop(now+duration);
  }
  function sample(name,gain=.44,location=0,speed=1) {
    const buffer=bank.get(name);
    if(buffer) layer(buffer,speed*(.96+rng()*.08),gain,0,0,location);
  }
  function tone(from,to,duration,gain,type='sine',delay=0) {
    const source=context.createOscillator(), level=context.createGain();
    const now=context.currentTime+delay;
    source.type=type;
    source.frequency.setValueAtTime(from,now);
    source.frequency.exponentialRampToValueAtTime(to,now+duration);
    level.gain.setValueAtTime(.001,now);
    level.gain.linearRampToValueAtTime(gain,now+.012);
    level.gain.exponentialRampToValueAtTime(.001,now+duration);
    source.connect(level).connect(bus);
    source.start(now);source.stop(now+duration);
  }
  function event(e,p) {
    const origin=e.enemy??e;
    const offset=origin.x==null?0:(origin.x-p.x)*Math.cos(p.yaw)+(origin.z-p.z)*Math.sin(p.yaw);
    const pan=Math.max(-.82,Math.min(.82,offset/12));
    switch(e.type) {
      case 'fire':
        sample(e.weapon?'scattergun':'revolver',.62);
        tone(e.weapon?120:158,38,.19,e.weapon?.42:.33,'triangle');
        layer(noise,1,.56,.1,2400,0);
        break;
      case 'blast':
        sample('plasma',.72,pan);
        tone(119,29,.63,.42,'triangle');
        layer(noise,.7,.65,.48,500,pan);
        break;
      case 'visor': sample('visor',.36,0,e.active?1:.74);break;
      case 'throw': tone(174,271,.19,.12,'triangle');break;
      case 'enemyFire': sample('revolver',.13,pan,.7);break;
      case 'reload': layer(noise,1.4,.45,.17,1700,0);break;
      case 'loaded': tone(460,210,.09,.13,'triangle');break;
      case 'swap': layer(noise,1.1,.38,.14,1200,0);break;
      case 'hit': tone(792,407,.085,.09,'triangle');break;
      case 'damage': tone(151,57,.25,.2,'triangle');break;
      case 'win':
        [147,220,294].forEach((hz,i)=>tone(hz,hz,.65,.14,'sine',i*.085));
        break;
      case 'loss': tone(177,35,.85,.23,'triangle');break;
    }
  }
  return {
    event,
    step(sprint){layer(noise,.81+rng()*.37,sprint?.32:.22,.13,515+rng()*180,0);},
    active(value){
      if(value) context.resume().catch(()=>{});
      ambience.gain.setTargetAtTime(value?.25:.001,context.currentTime,.22);
    }
  };
}
