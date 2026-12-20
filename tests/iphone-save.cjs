const {chromium,devices}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const fs=require('node:fs');

// Export real MP4s and stub the OS share sheet boundary only.
async function run(){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    fs.mkdirSync('tests/results',{recursive:true});
    const page=await browser.newPage({locale:'uk-UA',...devices['iPhone 13'],acceptDownloads:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      window.attempts=[];
      window.mode='cancel';
      Object.defineProperty(navigator,'canShare',{value:({files})=>
        mode!=='unsupported'&&files.length===1&&files[0] instanceof File&&files[0].type==='video/mp4'});
      Object.defineProperty(navigator,'share',{value:async data=>{
        const file=data.files[0];
        attempts.push({keys:Object.keys(data),name:file.name,active:navigator.userActivation.isActive});
        window.shared=file;
        if(mode==='cancel')throw new DOMException('Cancelled','AbortError');
        if(mode==='fail')throw new DOMException('Unavailable','NotAllowedError');
      }});
    });
    await page.goto(process.env.PREVIEW_URL||pathToFileURL(resolve('my2026moments.html')).href,{timeout:45000});
    const tap=s=>page.tap(s);
    await tap('#welcomeClose');
    assert(!await page.isVisible('#browseFiles'));
    assert.match(await page.getAttribute('#images','accept'),/\.heic/);
    await require('./photos.cjs').uploadPhotos(page);
    assert.equal(await page.innerText('#aspect [aria-pressed=true]'),'9:16');
    await tap('#export');
    await page.waitForSelector('#save:visible',{timeout:120000});
    assert(!await page.isVisible('#phoneSave'));
    assert(await page.isVisible('#photosSave'));
    assert.equal(await page.evaluate(()=>attempts.length),0);
    await page.screenshot({path:'tests/results/iphone-save.png'});
    await tap('#photosSave');
    assert(await page.isEnabled('#photosSave'));
    assert(await page.isVisible('#save'));
    assert.match(await page.innerText('#saveHint'),/меню «Поділитися»/);
    await page.evaluate(()=>window.mode='fail');
    await tap('#photosSave');
    assert.match(await page.innerText('#saveHint'),/Не вдалося/);
    await page.evaluate(()=>window.mode='success');
    await tap('#photosSave');
    const attempts=await page.evaluate(()=>window.attempts);
    assert.equal(attempts.length,3);
    for(const attempt of attempts)assert.deepEqual(attempt,{keys:['files'],name:'my2026moments-1080x1920.mp4',active:true});
    assert(await page.evaluate(async()=>{
      const file=new Uint8Array(await shared.arrayBuffer());
      const saved=new Uint8Array(await (await fetch(document.querySelector('#save').href)).arrayBuffer());
      return file.length>10000&&file.length===saved.length&&file.every((b,i)=>saved[i]===b);
    }));
    await tap('#cancel');
    await page.evaluate(()=>window.mode='unsupported');
    await tap('#aspect button:last-child');
    await tap('#export');
    await page.waitForSelector('#save:visible',{timeout:120000});
    assert(!await page.isVisible('#photosSave'));
    assert.match(await page.innerText('#saveHint'),/завантажений файл/);
    assert.equal(await page.getAttribute('#save','download'),'my2026moments-1080x1080.mp4');
    assert.deepEqual(errors,[]);
    console.log('MP4 sharing, cancellation, retry, file contents and fallback OK');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
