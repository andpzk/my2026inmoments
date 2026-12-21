const {chromium,devices}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {photos}=require('./photos.cjs');

async function checkPickerWait(page){
  // Hold the native picker open, then release individual image decodes manually.
  const choose=async selector=>{
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.tap(selector)]);
    return picker;
  };
  const wait=page.locator('#pickerWait');
  const cancelled=await choose('#empty');
  await wait.waitFor({state:'visible'});
  assert(await page.locator('#pickerWait progress:indeterminate').isVisible());
  await page.screenshot({path:'tests/results/iphone-wait.png'});
  await cancelled.setFiles([]);
  await wait.waitFor({state:'hidden',timeout:3000});
  assert(await page.isDisabled('#export'));
  await page.evaluate(()=>{
    const decode=window.createImageBitmap;
    window.pendingPhotos=new Map();
    window.decoded=[];
    window.restoreDecoder=()=>{window.createImageBitmap=decode};
    window.createImageBitmap=async(...args)=>{
      if(!(args[0] instanceof File))return decode(...args);
      await new Promise(resolve=>pendingPhotos.set(args[0].name,resolve));
      const bitmap=await decode(...args);
      decoded.push(bitmap);
      return bitmap;
    };
  });
  const pending=async n=>{
    await page.waitForFunction(size=>pendingPhotos.size===size,n,{timeout:5000});
    return page.evaluate(()=>[...pendingPhotos.keys()]);
  };
  const resume=name=>page.evaluate(key=>{
    pendingPhotos.get(key)();
    pendingPhotos.delete(key);
  },name);
  const files=photos(3);
  const [first,second,third]=files.map(f=>f.name);
  // Cancel with one thumbnail ready and two decodes in flight.
  await (await choose('#empty')).setFiles(photos(5));
  assert.deepEqual(await pending(2),[first,second]);
  await resume(first);
  assert.deepEqual(await pending(2),[second,third]);
  await page.tap('#cancel');
  await resume(second);
  await resume(third);
  await page.waitForSelector('#busy',{state:'hidden',timeout:5000});
  assert.equal(await page.innerText('#count'),'0 / 12');
  assert(await page.evaluate(()=>decoded.length===3&&decoded.every(b=>b.width===0)));
  const picker=await choose('#add');
  await wait.waitFor({state:'visible'});
  await picker.setFiles(files);
  // Finish the last two files first. Imported frames must keep selection order.
  for(let i=0;i<3;i++){
    await page.waitForFunction(n=>document.querySelector('#details').textContent==='Оброблено '+n+' з 3',i);
    assert.deepEqual(await pending(i===2?1:2),[[first,second],[first,third],[first]][i]);
    assert(!await wait.isVisible());
    assert.equal(await page.innerText('#details'),'Оброблено '+i+' з 3');
    assert.equal(await page.locator('#progress').evaluate(p=>p.position),i?i/3:-1);
    if(i===1)await page.screenshot({path:'tests/results/iphone-import.png'});
    await resume([second,third,first][i]);
  }
  await page.waitForSelector('#busy',{state:'hidden'});
  await page.evaluate(()=>window.restoreDecoder());
  assert.equal(await page.innerText('#count'),'3 / 12');
  const tiles=page.locator('.tile');
  assert.deepEqual(await tiles.evaluateAll(el=>el.map(e=>e.title.split(' · ')[0])),[first,second,third]);
  const thumb=await tiles.first().locator('canvas').elementHandle();
  await tiles.first().press('ArrowRight');
  assert(await thumb.evaluate(c=>c===document.querySelector('.tile:nth-child(2) canvas')));
  await tiles.nth(1).press('ArrowLeft');
  assert(await page.isEnabled('#export'));
  console.log('Parallel import, cancellation, ordering, thumbnail reuse and progress OK');
}

// Export real MP4s and stub the OS share sheet boundary only.
async function run(){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    fs.mkdirSync('tests/results',{recursive:true});
    const page=await browser.newPage({locale:'uk-UA',...devices['iPhone 13'],deviceScaleFactor:1,acceptDownloads:true});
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
    await checkPickerWait(page);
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
