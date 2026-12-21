const {chromium,devices}=require('playwright-core');
const {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {uploadPhotos}=require('./photos.cjs');

async function check(browser,mode){
  const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',acceptDownloads:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log(m.text().slice(0,300))});
  await page.addInitScript(mode=>{
    // Model video-only WebCodecs without relying on the device's user agent.
    if(mode==='no-audio'){
      for(const name of ['AudioEncoder','AudioDecoder','AudioData','EncodedAudioChunk'])Object.defineProperty(window,name,{value:undefined});
    }else if(mode==='no-video'){
      Object.defineProperty(window,'VideoEncoder',{value:undefined});
    }else{
      AudioEncoder.isConfigSupported=async config=>({config,supported:false});
    }
    Object.defineProperty(navigator,'canShare',{value:({files})=>files[0].type==='video/mp4'});
    Object.defineProperty(navigator,'share',{value:async({files})=>{window.shared=files[0]}});
  },mode);
  await page.goto(process.env.PREVIEW_URL||pathToFileURL('my2026moments.html').href,{timeout:60000});
  await page.tap('#welcomeClose');
  await uploadPhotos(page,3);
  if(mode==='unsupported')await page.tap('#aspect button:last-child');
  await page.tap('#export');
  await page.waitForSelector('#progress[hidden]',{state:'attached',timeout:120000});
  if(mode==='no-video'){
    assert.match(await page.innerText('#details'),/відеокодера/);
    assert(!await page.isVisible('#save'));
  }else{
    assert(await page.isVisible('#photosSave'),await page.innerText('#busy'));
    await page.tap('#photosSave');
    const [dl]=await Promise.all([page.waitForEvent('download'),page.tap('#save')]);
    const output='tests/results/iphone-'+mode+'.mp4';
    await dl.saveAs(output);
    assert.equal(await page.evaluate(()=>window.shared.size),fs.statSync(output).size);
    const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',output]));
    const video=streams.find(s=>s.codec_type==='video'),audio=streams.find(s=>s.codec_type==='audio');
    assert.deepEqual([video.codec_name,video.width,video.height,+video.nb_frames],['h264',1080,mode==='unsupported'?1080:1920,385]);
    assert.equal(audio.codec_name,'aac');
    assert(Math.abs(+audio.duration-+video.duration)<.08);
    const pcm=execFileSync('ffmpeg',['-v','error','-i',output,'-vn','-ar','16000','-ac','1','-f','s16le','-']);
    assert(pcm.length>16*32000-1000);
    for(const sec of [0,7,15]){
      let sum=0;
      for(let i=0;i<15000;i++)sum+=pcm.readInt16LE(sec*32000+i*2)**2;
      assert(Math.sqrt(sum/15000)>100,'Silent music at '+sec+'s');
    }
  }
  assert.deepEqual(errors,[]);
  console.log('iPhone codec test OK:',mode);
  await page.close();
}
async function run(){
  fs.mkdirSync('tests/results',{recursive:true});
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const mode of ['no-audio','unsupported','no-video'])await check(browser,mode);
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
