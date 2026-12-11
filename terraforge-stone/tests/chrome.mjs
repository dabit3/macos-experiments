import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const [url='http://127.0.0.1:8134/', out='.', port='29229', resolution='1280x720']=process.argv.slice(2);
const [width,height]=resolution.split('x').map(Number);
assert.ok(width>0&&height>0,'Expected a viewport such as 1920x1080');
const pages=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
const page=pages.find(t=>t.type==='page' && t.url===url);
assert.ok(page,'Open '+url+' in the Chrome instance before running this check');
const socket=new WebSocket(page.webSocketDebuggerUrl);
const offline=url.startsWith('file:');
await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=no;});
let serial=0;
const commands=new Map(), errors=[], requests=[];
socket.onmessage=e=>{
  const msg=JSON.parse(e.data);
  if(msg.id) {
    const [resolve,reject]=commands.get(msg.id);
    commands.delete(msg.id);
    if(msg.error) reject(Error(msg.error.message)); else resolve(msg.result);
  } else if(msg.method==='Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
  else if(msg.method==='Log.entryAdded' && msg.params.entry.level==='error') errors.push([msg.params.entry.text,msg.params.entry.url].filter(Boolean).join(' — '));
  else if(msg.method==='Network.requestWillBeSent' && /^https?:/.test(msg.params.request.url)) requests.push(msg.params.request.url);
};
const send=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++serial;
  commands.set(id,[resolve,reject]);socket.send(JSON.stringify({id,method,params}));
});
const js=async expression=>{
  const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
  return r.result.value;
};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(expr, time=10000) {
  for(const end=Date.now()+time;Date.now()<end;) {
    if(await js(expr)) return;
    await wait(100);
  }
  throw Error('Timed out: '+expr+'; '+await js(`[document.querySelector('#title-status')?.textContent,document.querySelector('#message')?.textContent].join(' / ')`)+'; page errors: '+errors.join(', '));
}
const text=id=>js(`document.getElementById('${id}').textContent`);
const keyDown=(code,key)=>send('Input.dispatchKeyEvent',{type:'keyDown',code,key});
const keyUp=(code,key)=>send('Input.dispatchKeyEvent',{type:'keyUp',code,key});
const key=async (code,name,hold=20)=>{
  await keyDown(code,name); await wait(hold); await keyUp(code,name);
};
const shot=async name=>{
  const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  await writeFile(join(out,'terraforge-'+name+'.png'),Buffer.from(data,'base64'));
};
const pos=selector=>js(`(()=>{const p=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:p.x+p.width/2,y:p.y+p.height/2}})()`);
async function click(selector){
  const point=typeof selector==='string'?await pos(selector):selector;
  await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
}
async function touch(selector,hold=30,dx=0){
  const point=await pos(selector);
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  if(dx) await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x+dx,y:point.y}]});
  await wait(hold);
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
async function viewport(width,height,mobile=false){
  await send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
  await send('Emulation.setTouchEmulationEnabled',{enabled:mobile});
}
const player=()=>js(`(()=>{
  const m=document.querySelector('#minimap'), d=m.getContext('2d').getImageData(0,0,m.width,m.height).data;
  let a=0,b=0,n=0;
  for(let i=0;i<d.length;i+=4)if(d[i]===255&&d[i+1]===243&&d[i+2]===201){a+=(i/4)%m.width+.5;b+=Math.floor(i/4/m.width)+.5;n++;}
  const u=(a/n-104)/3.85+1,v=(b/n-95)/3.35+24;
  return {x:(u+v)/2,y:(v-u)/2};
})()`);
async function moveTo(x,y){
  for(let i=0;i<20;i++){
    const p=await player(), a=x-p.x,b=y-p.y;
    if(Math.hypot(a,b)<.55){await wait(450);return;}
    const horizontal=Math.abs(a)>Math.abs(b), amount=horizontal?a:b;
    const chord=horizontal?(a>0?[['KeyD','d'],['KeyS','s']]:[['KeyA','a'],['KeyW','w']])
      :(b>0?[['KeyA','a'],['KeyS','s']]:[['KeyD','d'],['KeyW','w']]);
    for(const [code,name] of chord) await keyDown(code,name);
    await wait(Math.max(62,Math.min(340,Math.abs(amount)/3.6*700)));
    for(const [code,name] of chord) await keyUp(code,name);
    await wait(120);
  }
  throw Error(`Cannot move to ${x},${y} from ${JSON.stringify(await player())}`);
}
async function tile(x,y){
  const p=await player(), unit=Math.max(33,Math.min(58,width/24,height/11));
  await click({x:width*.5+(x-y-p.x+p.y-.5)*unit,y:height*.48+(x+y-p.x-p.y)*unit*.52});
}
const sample=()=>js(`new Promise(resolve=>{
  const durations=[];let start,last;
  function frame(t){
    start??=t;
    if(last!==undefined)durations.push(t-last);
    last=t;
    if(t-start<3000)requestAnimationFrame(frame);
    else {
      durations.sort((a,b)=>a-b);
      resolve({fps:Math.round(durations.length*1000/(t-start)),p95:durations[Math.floor(durations.length*.95)].toFixed(1)});
    }
  }
  requestAnimationFrame(frame);
})`);
try {
  await send('Page.enable');
  await send('Page.bringToFront');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Log.clear');
  await send('Network.enable');
  errors.length=0;
  await viewport(width,height);
  await send('Page.reload',{ignoreCache:true});
  await until('document.getElementById("start")?.disabled === false',25000);
  if(offline) await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  const saved=await js('localStorage.getItem("terraforge:best:1")');
  await shot('title');
  await key('Enter','Enter');
  await until('!document.getElementById("hud").hidden');
  const dayStarted=Date.now();
  await shot('day');
  const gpu=await js(`(()=>{
    const gl=document.querySelector('#world').getContext('webgl2'), debug=gl.getExtension('WEBGL_debug_renderer_info');
    return {renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),size:gl.drawingBufferWidth+'×'+gl.drawingBufferHeight};
  })()`);
  const frameStats=await sample();
  assert.ok(frameStats.fps>0);
  console.log(`WebGL ${gpu.size} · ${gpu.renderer}`);
  console.log(`Day: ${frameStats.fps} fps (p95 ${frameStats.p95} ms)`);
  await key('KeyA','a',320);
  await key('KeyE','e');
  await wait(450);
  await key('KeyE','e');
  await until('Number(document.getElementById("bag-granite").textContent) > 2 || Number(document.getElementById("bag-timber").textContent) > 2');
  await shot('mining');
  await key('Digit2','2');
  await key('KeyC','c');
  await until('document.querySelectorAll(".slot small")[1].textContent === "1"');
  await shot('crafting');
  await key('KeyE','e');
  await until('document.querySelector(".pickup.placed .icon.flame")');
  await shot('placement');
  console.log(`${width} × ${height}: keyboard start, movement, mining, crafting and placing verified`);
  assert.equal(await js('localStorage.getItem("terraforge:best:1")'),saved,'best must not be written mid-run');
  await key('Digit1','1');
  await moveTo(11,11);
  await moveTo(13,11);
  await moveTo(13,12);
  await moveTo(15.8,12);
  for(let i=0;i<3;i++){await tile(17,11);await wait(430);}
  await until('Number(document.getElementById("bag-iron").textContent) === 3');
  await moveTo(17,12);
  await moveTo(17,11);
  for(let i=0;i<3;i++){await tile(18,10);await wait(430);}
  await until('Number(document.getElementById("bag-iron").textContent) >= 4');
  await moveTo(17,12);
  await moveTo(15,12);
  for(let i=0;i<2;i++){await tile(15,13);await wait(430);}
  if(Number(await text('bag-granite'))<4) {
    for(let i=0;i<2;i++){await tile(15,11);await wait(430);}
  }
  if(Number(await text('bag-timber'))<4) {
    await moveTo(15,14);
    for(let i=0;i<2;i++){await tile(16,15);await wait(430);}
    await moveTo(15,12);
  }
  await until('Number(document.getElementById("bag-timber").textContent) >= 4 && Number(document.getElementById("bag-granite").textContent) >= 4');
  await key('Digit4','4');
  await key('KeyC','c');
  await key('KeyC','c');
  await until('document.querySelectorAll(".slot small")[3].textContent === "2"');
  await moveTo(14.45,12);
  await tile(13,11);
  await until('document.querySelectorAll(".slot small")[3].textContent === "1"');
  await moveTo(13.1,12.15);
  await moveTo(11,11.65);
  await tile(11,10);
  await until('document.querySelectorAll(".slot small")[3].textContent === ""');
  await key('Digit1','1');
  await moveTo(9,11);
  await moveTo(7,11);
  await moveTo(7,12);
  await shot('shoreline');
  await until('document.getElementById("phase").textContent === "Nightfall"',160000);
  const nightStarted=Date.now();
  assert.ok(nightStarted-dayStarted>=69000,'the full day must elapse without using the bell');
  console.log('Night siege started after '+((nightStarted-dayStarted)/1000).toFixed(1)+' s of daylight');
  await wait(730);
  await shot('nightfall');
  await wait(10400);
  await shot('night');
  const siegeFrames=await sample();
  console.log(`Siege: ${siegeFrames.fps} fps (p95 ${siegeFrames.p95} ms)`);
  await until('!document.getElementById("outcome").hidden',110000);
  assert.equal(await text('outcome-title'),'Dawn Breaks');
  assert.ok(Date.now()-nightStarted>=47000,'the full night must elapse before a win');
  await shot('victory');
  assert.ok(Number(await text('best'))>=35);
  console.log('Dawn Breaks: full 70-second day and 48-second siege, '+await text('kills')+' slain');
  await click('#restart');
  await click('#dusk');
  await wait(9500);
  await shot('under-siege');
  await until('document.getElementById("outcome-title").textContent==="The Valley Fell" && !document.getElementById("outcome").hidden',110000);
  await shot('defeat');
  await click('#restart');
  await until('document.getElementById("phase").textContent === "Daylight" && document.getElementById("outcome").hidden');
  await viewport(390,844,true);
  const before=await player();
  await touch('#thumbstick',340,-32);
  await wait(160);
  const after=await player();
  assert.ok(Math.hypot(after.x-before.x,after.y-before.y)>.35);
  await touch('#use');
  await wait(450);
  await touch('#use');
  await until('Number(document.getElementById("bag-granite").textContent) > 2 || Number(document.getElementById("bag-timber").textContent) > 2');
  assert.equal(await js('window.innerWidth'),390);
  assert.equal(await js('window.innerHeight'),844);
  await shot('portrait');
  console.log('390 × 844: touch movement and action verified after restart');
  assert.deepEqual(errors,[]);
  console.log('No page exceptions or console errors');
  if(offline) {
    assert.deepEqual(requests,[]);
    console.log('Standalone: no HTTP requests with network disabled');
  }
} catch(error) {
  await shot('failure');
  throw error;
} finally {
  if(offline) await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await send('Emulation.clearDeviceMetricsOverride');
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  socket.close();
}
