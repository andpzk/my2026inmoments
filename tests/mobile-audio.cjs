const {chromium,devices}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');

// Exercise the audio routes with real Chromium playback. The iOS ringer switch
// and the device speakers still need a physical iPhone check.
async function check(browser,session){
  const page=await browser.newPage({locale:'uk-UA',...devices['iPhone 13']});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.addInitScript(session=>{
    Object.defineProperty(navigator,'audioSession',{value:session?{type:'auto'}:undefined});
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(...args){
      if(args[0]===this.context.destination&&this.context instanceof AudioContext){
        window.sessionAtStart=navigator.audioSession?.type;
        window.meter=this.context.createAnalyser();
        connect.call(this,window.meter);
      }
      return connect.apply(this,args);
    };
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      window.track=this;
      return play.call(this);
    };
  },session);
  try{
    await page.goto(process.env.PREVIEW_URL||pathToFileURL(resolve('my2026moments.html')).href,{timeout:45000});
    await page.tap('#welcomeClose');
    await require('./photos.cjs').uploadPhotos(page);
    assert(await page.isChecked('#musicOn'));
    await page.tap('#play');
    await page.waitForFunction(()=>Number(document.querySelector('#seek').value)>10);
    if(session){
      assert.equal(await page.evaluate(()=>window.sessionAtStart),'playback');
      await page.waitForFunction(()=>{
        const samples=new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(samples);
        return Math.max(...samples)>.02;
      });
    }else{
      assert(await page.evaluate(()=>track.currentTime>.1&&!track.paused&&!track.muted));
    }
    await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
    assert.equal(await page.getAttribute('#play','aria-label'),'Відтворити');
    if(session)assert.equal(await page.evaluate(()=>navigator.audioSession.type),'auto');
    else assert(await page.evaluate(()=>track.paused));
    const position=Number(await page.inputValue('#seek'));
    await page.tap('#play');
    await page.waitForFunction(n=>Number(document.querySelector('#seek').value)>n+5,position);
    if(session)assert.equal(await page.evaluate(()=>navigator.audioSession.type),'playback');
    else assert(await page.evaluate(n=>track.currentTime>n/24,position));
    await page.tap('#play');
    assert.deepEqual(errors,[]);
    console.log(session?'Web Audio signal and playback session OK':'Native music playback and resume OK');
  }finally{await page.close()}
}
async function run(){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    await check(browser,true);
    await check(browser,false);
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
