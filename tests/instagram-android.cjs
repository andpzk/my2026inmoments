const {chromium,devices}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');

// Simulate the in-app browser with and without file sharing and block downloads.
const url=process.env.PREVIEW_URL||'https://example.test/editor/';
async function check(browser,share){
  const device=devices['Pixel 7'];
  const page=await browser.newPage({...device,userAgent:device.userAgent+' Instagram 380.0 Android',
    locale:share?'en-US':'uk-UA',viewport:{width:360,height:610},deviceScaleFactor:1,acceptDownloads:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  if(!process.env.PREVIEW_URL)await page.route(url+'*',route=>route.fulfill({path:'my2026moments.html',contentType:'text/html'}));
  await page.addInitScript(share=>{
    Object.defineProperty(navigator,'clipboard',{value:{async writeText(value){
      if(!share)throw new DOMException('Blocked','NotAllowedError');
      window.copied=value;
    }}});
    // The reported browser advertises a picker but never allows choosing a folder.
    window.pickerCalls=0;
    Object.defineProperty(window,'showSaveFilePicker',{value:async()=>{
      window.pickerCalls++;
      throw new DOMException('Cancelled','AbortError');
    }});
    document.addEventListener('click',e=>{
      if(window.blockDownload&&e.target.closest('#save'))e.preventDefault();
    },true);
    Object.defineProperty(navigator,'canShare',{value:()=>share});
    Object.defineProperty(navigator,'share',{value:async({files})=>{
      window.file=files[0];
      if(window.cancelShare)throw new DOMException('cancelled','AbortError');
      if(window.rejectShare)throw new DOMException('unavailable','NotAllowedError');
    }});
  },share);
  const session=await page.context().newCDPSession(page);
  await session.send('Page.enable');
  const attempts=[];
  session.on('Page.frameRequestedNavigation',event=>{
    if(event.url.startsWith('intent:'))attempts.push(event.url);
  });
  await page.goto(url+'?tracking=123#test',{timeout:60000});
  const tap=s=>page.tap(s);
  await page.waitForSelector('#browserChoice:visible');
  assert(!await page.isVisible('#welcome'));
  const intent=url.replace('https:','intent:')+'#Intent;scheme=https;end';
  assert.equal(await page.getAttribute('#openBrowser','href'),intent);
  assert.equal(await page.innerText('#openBrowser'),share?'Open in browser':'Відкрити у браузері');
  assert(await page.locator('#browserChoice').evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1));
  await page.screenshot({path:'tests/results/android-choice-'+share+'.png'});
  assert.deepEqual(attempts,[]);
  await tap('#openBrowser');
  assert.deepEqual(attempts,[intent]);
  await tap('#copyEditor');
  if(share)assert.equal(await page.evaluate(()=>window.copied),url);
  else{
    assert(await page.isVisible('#editorLink'));
    assert.equal(await page.inputValue('#editorLink'),url);
  }
  await tap('#stayHere');
  await page.waitForSelector('#welcome:visible');
  await tap('#welcomeClose');
  await page.waitForFunction(()=>localStorage.getItem('my2026inmoments:welcome'));
  await page.reload();
  await page.waitForSelector('#browserChoice:visible');
  assert.deepEqual(attempts,[intent]);
  await tap('#stayHere');
  await page.waitForSelector('#empty:enabled');
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(page.url(),url+'?tracking=123#test');
  await require('./photos.cjs').uploadPhotos(page);
  if(!share)await tap('#aspect button:last-child');
  await tap('#export');
  await page.waitForSelector('#save:visible',{timeout:120000});
  assert.equal(await page.isVisible('#photosSave'),share);
  assert(!await page.isVisible('#phoneSave'));
  assert.doesNotMatch(await page.innerText('#busy'),/Instagram|Chrome/i);
  const label=share?'Download video':'Завантажити відео';
  assert.equal(await page.innerText('#save'),label);
  assert.match(await page.innerText('#saveHint'),share?/Downloads/:/Завантаження/);
  assert(await page.locator('#save').evaluate(el=>el.classList.contains('primary')&&el.nextElementSibling.id==='phoneSave'));
  await page.screenshot({path:'tests/results/instagram-save-'+share+'.png'});
  const [download]=await Promise.all([page.waitForEvent('download'),tap('#save')]);
  const name='my2026moments-1080x'+(share?'1920':'1080')+'.mp4';
  assert.equal(download.suggestedFilename(),name);
  const path='tests/results/instagram-'+name;
  await download.saveAs(path);
  const data=fs.readFileSync(path);
  assert(data.length>100000);
  const {streams}=JSON.parse(require('node:child_process').execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path]));
  const video=streams.find(s=>s.codec_type==='video');
  assert.deepEqual([video.width,video.height,Number(video.nb_frames)],[1080,share?1920:1080,385]);
  assert(streams.some(s=>s.codec_type==='audio'));
  await page.evaluate(()=>window.blockDownload=true);
  await tap('#save');
  assert.match(await page.innerText('#status'),share?/Check Downloads/:/Завантаження/);
  assert.match(await page.innerText('#saveHint'),share?/Share video/:/Запит надіслано/);
  assert.doesNotMatch(await page.innerText('#busy'),/Instagram|Chrome/i);
  assert.equal(await page.innerText('#save'),label);
  assert(!await page.isVisible('#saveHint.saved'));
  assert(await page.evaluate(()=>document.querySelector('#savedPreview').src===document.querySelector('#save').href));
  await page.waitForFunction(()=>document.querySelector('#savedPreview').videoWidth===1080);
  assert(await page.locator('#busy').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await page.screenshot({path:'tests/results/instagram-blocked-'+share+'.png'});
  if(share){
    await page.evaluate(()=>window.cancelShare=true);
    await tap('#photosSave');
    assert.match(await page.innerText('#saveHint'),/cancelled/);
    await page.evaluate(()=>window.cancelShare=false);
    await tap('#photosSave');
    assert(await page.evaluate(()=>window.file.size>100000&&window.file.type==='video/mp4'));
    assert.match(await page.innerText('#saveHint'),/app you selected/);
    await page.evaluate(()=>window.rejectShare=true);
    await tap('#photosSave');
    assert(!await page.isVisible('#phoneSave'));
    assert.match(await page.innerText('#saveHint'),/Download video/);
  }
  assert.equal(await page.evaluate(()=>window.pickerCalls),0);
  // Closing the dialog releases its player and URL. A retry must reuse the
  // finished file, and a subsequent edit must render a fresh file.
  await page.evaluate(async()=>{
    window.previousFile=await (await fetch(document.querySelector('#save').href)).blob();
    window.encoders=0;
    const configure=VideoEncoder.prototype.configure;
    VideoEncoder.prototype.configure=function(...args){
      window.encoders++;
      return configure.apply(this,args);
    };
  });
  await tap('#cancel');
  await page.waitForFunction(()=>!document.querySelector('#savedPreview').hasAttribute('src'));
  await tap('#export');
  await page.waitForSelector('#save:visible',{timeout:5000});
  assert.equal(await page.evaluate(()=>window.encoders),0);
  assert(await page.evaluate(async()=>{
    const a=new Uint8Array(await window.previousFile.arrayBuffer());
    const b=new Uint8Array(await (await fetch(document.querySelector('#save').href)).arrayBuffer());
    return a.length===b.length&&a.every((v,i)=>v===b[i]);
  }));
  await tap('#cancel');
  if(share)await page.fill('#left','another caption');
  else await tap('#musicOn');
  await tap('#export');
  await page.waitForFunction(()=>window.encoders>0);
  await tap('#cancel');
  await page.waitForSelector('#busy',{state:'hidden'});
  assert.deepEqual(attempts,[intent]);
  assert.deepEqual(errors,[]);
  console.log('Instagram Android, file sharing:',share,'manual browser choice, clipboard fallback, export, blocked download and retry OK');
  await page.close();
}
async function run(){
  fs.mkdirSync('tests/results',{recursive:true});
  const browser=await chromium.launch({channel:'chrome'});
  try{
    await check(browser,false);
    await check(browser,true);
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
