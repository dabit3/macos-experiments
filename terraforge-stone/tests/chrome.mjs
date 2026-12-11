import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const [url='http://127.0.0.1:8134/', out='.', port='29229']=process.argv.slice(2);
const pages=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
const page=pages.find(t=>t.type==='page' && t.url===url);
assert.ok(page,'Open '+url+' in the Chrome instance before running this check');
const socket=new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=no;});
let serial=0;
const commands=new Map(), errors=[];
socket.onmessage=e=>{
  const msg=JSON.parse(e.data);
  if(msg.id) {
    const [resolve,reject]=commands.get(msg.id);
    commands.delete(msg.id);
    if(msg.error) reject(Error(msg.error.message)); else resolve(msg.result);
  } else if(msg.method==='Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
  else if(msg.method==='Log.entryAdded' && msg.params.entry.level==='error') errors.push([msg.params.entry.text,msg.params.entry.url].filter(Boolean).join(' — '));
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
  throw Error('Timed out: '+expr+'; '+await js(`[document.querySelector('#title-status').textContent,document.querySelector('#message').textContent].join(' / ')`));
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
  const point=await pos(selector);
  await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
}
async function touch(selector,hold=30){
  const point=await pos(selector);
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await wait(hold);
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
async function viewport(width,height,mobile=false){
  await send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
  await send('Emulation.setTouchEmulationEnabled',{enabled:mobile});
}
try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Log.clear');
  errors.length=0;
  await viewport(1280,720);
  await send('Page.reload',{ignoreCache:true});
  await until('document.getElementById("start")?.disabled === false');
  const saved=await js('localStorage.getItem("terraforge:best:1")');
  await shot('title');
  await key('Enter','Enter');
  await until('!document.getElementById("hud").hidden');
  const fps=await js(`new Promise(resolve=>{let start,frames=0; function sample(t){start??=t;frames++; if(t-start<1500) requestAnimationFrame(sample); else resolve(Math.round((frames-1)*1000/(t-start)));}requestAnimationFrame(sample);})`);
  assert.ok(fps>0);
  console.log('Chrome gameplay sample: '+fps+' fps');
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
  await until('document.getElementById("message").textContent === "Torch placed."');
  await shot('day');
  console.log('1280 × 720: keyboard start, movement, mining, crafting and placing verified');
  assert.equal(await js('localStorage.getItem("terraforge:best:1")'),saved,'best must not be written mid-run');
  await click('#dusk');
  await until('document.getElementById("phase").textContent === "Nightfall"');
  await wait(10400);
  await shot('night');
  await until('!document.getElementById("outcome").hidden',65000);
  await shot((await text('outcome-title'))==='Dawn Breaks'?'victory':'defeat');
  assert.ok(Number(await text('best'))>=35);
  console.log('Night siege, finished run and saved best score: '+await text('outcome-title'));
  await click('#restart');
  await until('document.getElementById("phase").textContent === "Daylight" && document.getElementById("outcome").hidden');
  await viewport(390,844,true);
  await touch('[data-motion="left"]',340);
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
} catch(error) {
  await shot('failure');
  throw error;
} finally {
  await send('Emulation.clearDeviceMetricsOverride');
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  socket.close();
}
