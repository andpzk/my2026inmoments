const {chromium,devices}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');

// Simulate the in-app browser with and without file sharing and block downloads.
const url=process.env.PREVIEW_URL||'https://example.test/editor/';
async function check(browser,share){
  const device=devices['Pixel 7'];
  const page=await browser.newPage({...device,userAgent:device.userAgent+' Instagram 380.0 Android',
    locale:share?'en-US':'uk-UA',viewport:{width:360,height:610},deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  if(!process.env.PREVIEW_URL)await page.route(url+'*',route=>route.fulfill({path:'my2026moments.html',contentType:'text/html'}));
  await page.addInitScript(share=>{
    // Desktop Chrome exposes a picker even when emulating a WebView.
    Object.defineProperty(window,'showSaveFilePicker',{value:undefined});
    document.addEventListener('click',e=>{
      if(e.target.closest('#save'))e.preventDefault();
    },true);
    Object.defineProperty(navigator,'canShare',{value:()=>share});
    Object.defineProperty(navigator,'share',{value:async({files})=>{
      window.file=files[0];
      if(window.cancelShare)throw new DOMException('cancelled','AbortError');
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
  await page.waitForSelector('#welcome:visible');
  assert.equal(await page.locator('#browserTip,#openChrome,a[href^="intent:"]').count(),0);
  assert.deepEqual(attempts,[]);
  await tap('#welcomeClose');
  await page.waitForFunction(()=>localStorage.getItem('my2026inmoments:welcome'));
  await page.reload();
  await page.waitForSelector('#empty:enabled');
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(page.url(),url+'?tracking=123#test');
  await require('./photos.cjs').uploadPhotos(page);
  await tap('#export');
  await page.waitForSelector('#save:visible',{timeout:120000});
  assert.equal(await page.isVisible('#photosSave'),share);
  assert(!await page.isVisible('#phoneSave'));
  assert.doesNotMatch(await page.innerText('#busy'),/Instagram|Chrome/i);
  assert.match(await page.innerText('#saveHint'),share?/share menu/:/завантаженнях/);
  await tap('#save');
  assert.match(await page.innerText('#saveHint'),share?/Share video/:/Завантаження/);
  assert.doesNotMatch(await page.innerText('#busy'),/Instagram|Chrome/i);
  assert.equal(await page.innerText('#save'),share?'Try again':'Спробувати ще раз');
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
  }
  await tap('#cancel');
  await page.waitForFunction(()=>!document.querySelector('#savedPreview').hasAttribute('src'));
  assert.deepEqual(attempts,[]);
  assert.deepEqual(errors,[]);
  console.log('Instagram Android, file sharing:',share,'direct entry, export, blocked download and preview OK');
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
