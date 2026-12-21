const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve,join}=require('node:path');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const dir=resolve('tests/results');
fs.mkdirSync(dir,{recursive:true});
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({locale:'uk-UA',viewport:{width:1440,height:900},acceptDownloads:true});
 const errors=[];
 page.setDefaultTimeout(9000);
 page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
 page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log(m.text().slice(0,350))});
 page.on('request',r=>{if(r.url().startsWith('http'))errors.push('Network request')});
 const click=sel=>page.locator(sel).click();
 const wait=async()=>page.locator('#busy').waitFor({state:'hidden'});
 const slide=(id,n)=>page.locator(id).evaluate((e,n)=>{e.value=n;e.dispatchEvent(new Event('input'))},n);
 try{
  await page.goto(pathToFileURL(resolve('my2026moments.html')).href);
  await page.waitForSelector('#welcome:visible');
  assert.equal(await page.locator('.tile,#demo').count(),0);
  assert(await page.locator('.postcards img').evaluateAll(images=>images.length===3&&images.every(img=>img.naturalWidth>0)));
  await page.evaluate(()=>document.fonts.ready);
  assert(await page.isVisible('#welcome'));
  assert.equal(await page.getAttribute('#instagram','href'),'https://www.instagram.com/andpzk/');
  assert.equal(await page.getAttribute('#instagram','target'),'_blank');
  assert.equal((await page.innerText('#instagram')).trim(),'Підписатися на автора');
  assert(!await page.isVisible('#startEditing'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  assert(!await page.isVisible('#startEditing'));
  for(const [width,height] of [[1440,900],[320,568],[390,844],[844,390]]){
    await page.setViewportSize({width,height});
    assert(await page.locator('#welcome').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.screenshot({path:join(dir,'welcome-'+width+'.png'),animations:'disabled'});
  }
  await page.setViewportSize({width:390,height:844});
  await page.context().route('https://www.instagram.com/**',r=>r.fulfill({status:200,body:'Instagram test'}));
  const [profile]=await Promise.all([page.waitForEvent('popup'),click('#instagram')]);
  await profile.waitForLoadState();
  assert.equal(profile.url(),'https://www.instagram.com/andpzk/');
  assert(await page.isVisible('#welcome'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('my2026inmoments:welcome')),null);
  await profile.close();
  await page.bringToFront();
  // Headless Chrome can leave the opener focused for the whole popup lifecycle.
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  assert(!await page.isVisible('#instagram'));
  assert.equal((await page.innerText('#startEditing')).trim(),'Я підписався');
  await page.screenshot({path:join(dir,'welcome-return.png'),animations:'disabled'});
  await page.reload();
  await page.waitForSelector('#startEditing:visible');
  assert(!await page.isVisible('#instagram'));
  await click('#startEditing');
  await page.waitForFunction(()=>localStorage.getItem('my2026inmoments:welcome')==='dismissed');
  await page.reload();
  await page.waitForSelector('#empty:visible');
  assert.equal(await page.innerText('#count'),'0 / 12');
  assert(await page.isDisabled('#play'));
  assert(await page.isDisabled('#export'));
  await page.screenshot({path:join(dir,'empty-mobile.png')});
  await require('./photos.cjs').uploadPhotos(page,9);
  await page.evaluate(()=>document.fonts.ready);
  assert(!await page.isVisible('#welcome'));
  assert.equal(await page.locator('.brand').textContent(),'my 2026 in moments');
  assert.match(await page.title(),/^my 2026 in moments/);
  for(const [width,height] of [[1440,900],[320,640],[366,780],[390,844],[801,900],[1280,800]]){
    await page.setViewportSize({width,height});
    assert(await page.locator('.bar').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Header overflow at '+width);
    await page.evaluate(()=>scrollTo(0,0));
    assert.equal(await page.locator('#export').count(),1);
    const exportButton=page.locator('header #export');
    const btn=await exportButton.boundingBox(),header=await page.locator('header').boundingBox();
    assert(btn.y>=0&&btn.y+btn.height<=header.height&&btn.x+btn.width<=width);
    assert((await page.locator('#player').boundingBox()).y>=header.height);
    await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    if(width<=800)assert(await page.evaluate(()=>scrollY>0));
    assert.deepEqual(await exportButton.boundingBox(),btn);
    assert(await exportButton.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }));
    if(width===390)await page.screenshot({path:join(dir,'export-scrolled.png')});
    await page.evaluate(()=>scrollTo(0,0));
    await page.locator('#player').evaluate(el=>el.classList.add('expanded'));
    assert(await page.evaluate(()=>document.elementFromPoint(8,8).closest('#player')!==null));
    await page.locator('#player').evaluate(el=>el.classList.remove('expanded'));
    await page.screenshot({path:join(dir,width+'.png'),fullPage:true});
    if(width>800)assert(await page.locator('#strip').evaluate(e=>e.scrollHeight<=e.clientHeight+1));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  console.log('Layouts OK');
  assert(await page.isChecked('#musicOn'));
  assert.equal(await page.locator('#library,#audio,#music,#sync,input[accept*="audio"]').count(),0);
  assert.equal(await page.getAttribute('#seek','max'),'385');
  assert.equal(await page.locator('#quality,#speed,#titles,.texts,#size').count(),0);
  assert.deepEqual(await page.locator('#aspect button').allTextContents(),['9:16','1:1']);
  assert.equal(await page.innerText('#aspect [aria-pressed=true]'),'9:16');
  assert.equal(await page.inputValue('#left'),'my 2026');
  assert.equal(await page.inputValue('#right'),'in moments');
  assert.equal(await page.inputValue('#seek'),'0');
  const capture=()=>page.locator('#preview').evaluate(c=>c.toDataURL('image/jpeg',.4));
  const still=await capture();
  await slide('#seek',20);
  assert.equal(still,await capture());
  await slide('#seek',21);
  assert.notEqual(still,await capture());
  await slide('#seek',0);
  for(const format of ['1:1','9:16']){
    await page.locator('#aspect button').filter({hasText:format}).click();
    const [a,b]=format.split(':').map(Number);
    // Allow resize handlers and layout to settle after changing the viewport.
    const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    for(const [width,height] of [[320,460],[375,548],[390,664],[430,800]]){
      await page.setViewportSize({width,height});
      await page.evaluate(()=>scrollTo(0,0));
      await settle();
      const preview=page.locator('#preview'),initial=await preview.boundingBox();
      const controls=await page.locator('.controls').boundingBox();
      assert(initial.y>=(await page.locator('header').boundingBox()).height);
      assert(controls.y+controls.height<=height-12);
      assert((await page.locator('#seek').boundingBox()).width>=35);
      if(width===390){
        assert(Math.abs(initial.width/initial.height-a/b)<.003);
        if(format==='9:16')assert(controls.y+controls.height>height-16);
      }
      // Simulate the browser toolbar collapsing as a phone user scrolls.
      await page.evaluate(()=>scrollTo(0,180));
      await page.setViewportSize({width,height:height+130});
      await settle();
      const scrolled=await preview.boundingBox();
      assert.equal(scrolled.width,initial.width);
      assert.equal(scrolled.height,initial.height);
    }
    await page.setViewportSize({width:1280,height:800});
    await page.evaluate(()=>scrollTo(0,0));
    assert.equal(await page.locator('#preview').evaluate(c=>c.width/c.height),a/b);
    assert(Math.abs(await page.locator('#stage').evaluate(e=>e.clientWidth/e.clientHeight)-a/b)<.003);
    const bounds=await page.evaluate(()=>{
      const c=document.getElementById('preview'),ctx=c.getContext('2d');
      const w=c.width,h=c.height;
      function set(left,right){
        document.getElementById('left').value=left;
        const input=document.getElementById('right');
        input.value=right;input.dispatchEvent(new Event('input'));
        return ctx.getImageData(0,0,w,h).data;
      }
      const blank=set('','');
      function measure(left,right){
        const data=set(left,right);
        let x0=w,x1=-1,y0=h,y1=-1;
        for(let i=0;i<data.length;i+=4){
          if(data[i]-blank[i]<36&&data[i+1]-blank[i+1]<36&&data[i+2]-blank[i+2]<36)continue;
          const x=(i/4)%w,y=Math.floor(i/4/w);
          x0=Math.min(x0,x);x1=Math.max(x1,x);
          y0=Math.min(y0,y);y1=Math.max(y1,y);
        }
        return [x0/w,x1/w,y0/h,y1/h];
      }
      const results=[measure('my 2026',''),measure('','in moments'),
        measure('Мої улюблені моменти цієї зими','Ш'.repeat(52)),
        measure('Ш'.repeat(52),''),measure('','Щ'.repeat(52))];
      set('my 2026','in moments');
      return results;
    });
    console.log(format,'caption bounds',bounds);
    for(const [l,r,top,bottom] of bounds)assert(l>=.002&&r<=.998&&r>l&&top>.36&&bottom<.64);
    if(format==='9:16'){
      assert(Math.abs(bounds[0][0]-.07)<.004&&Math.abs(bounds[1][1]-.93)<.004);
      assert(bounds[0][1]<.26&&bounds[1][0]>.67);
      // Check the visible video area in the reference Reel, excluding the bottom bar.
      const scaledWidth=1166*9/16, crop=(scaledWidth-589)/2;
      for(const [l,r] of bounds){
        assert(l*scaledWidth-crop>=10&&(1-r)*scaledWidth-crop>=10);
      }
      await page.locator('#preview').screenshot({path:join(dir,'captions-reels.png')});
    }else{
      assert(bounds[0][0]<.012&&bounds[1][1]>.977&&bounds[1][1]<.986);
      assert(Math.abs((1-bounds[1][1])-bounds[0][0]-.01232)<.004);
      assert(bounds[0][1]<.2&&bounds[1][0]>.73);
    }
  }
  if(process.env.CAPTIONS_ONLY){
    await click('#aspect button:first-child');
    await testExport(1080,1920,true,385);
    await page.fill('#left','моє літо');
    await page.fill('#right','2026');
    await click('#aspect button:last-child');
    await testExport(1080,1080,true,385);
    assert.deepEqual(errors,[]);
    console.log('Captions OK');
    return;
  }
  if(process.env.LAYOUT_ONLY){
    assert.deepEqual(errors,[]);
    console.log('Preview OK');
    return;
  }
  if(process.env.LIMIT_ONLY){
    const data=await page.locator('.tile canvas').evaluateAll(nodes=>nodes.map(c=>c.toDataURL().split(',')[1]));
    await click('#clear');await click('#confirm .primary');await page.waitForSelector('#empty');
    const files=Array.from({length:14},(_,i)=>({name:'shot-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(data[i%data.length],'base64')}));
    const load=async list=>{await page.setInputFiles('#images',list);await wait()};
    async function verify(n){
      assert.equal(await page.locator('.tile').count(),n);
      assert.equal(await page.textContent('#count'),n+' / 12');
      assert.equal(await page.isDisabled('#add'),n===12);
      assert.equal(await page.isDisabled('#export'),n===0);
      if(n)assert.equal(await page.getAttribute('#seek','max'),'385');
    }
    await load(files);
    await verify(12);
    assert.match(await page.textContent('#notice'),/— 2\./);
    assert.match(await page.locator('.tile').last().getAttribute('aria-label'),/shot-11.png/);
    await page.evaluate(()=>{
      const transfer=new DataTransfer();
      transfer.items.add(new File(['test'],'extra.png',{type:'image/png'}));
      document.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer}));
    });
    await verify(12);
    assert.match(await page.textContent('#notice'),/Уже є 12/);
    await page.locator('.tile').last().press('Delete');
    await verify(11);
    await load(files.slice(12));
    await verify(12);
    assert.match(await page.textContent('#notice'),/— 1\./);
    await page.waitForSelector('#notice',{state:'hidden'});
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(dir,'limit-'+width+'.png'),fullPage:true});
    }
    await testExport(1080,1920,true,385);
    await click('#clear');await click('#confirm .primary');await page.waitForSelector('#empty');
    await verify(0);await load(files.slice(0,3));await verify(3);
    // A failed decode must free its reserved slot, without disturbing the
    // frames already in the project or letting the next batch exceed 12.
    const broken={name:'broken.png',mimeType:'image/png',buffer:Buffer.from('invalid')};
    await load([files[3],broken,...files.slice(4)]);
    await verify(12);
    assert.deepEqual(await page.locator('.tile').evaluateAll(nodes=>nodes.map(n=>n.title.split(' · ')[0])),
      files.slice(0,12).map(f=>f.name));
    assert.match(await page.innerText('#notice'),/Пропущено файлів — 1/);
    assert.match(await page.innerText('#notice'),/пропущених файлів — 2/);
    assert.deepEqual(errors,[]);
    console.log('Limit OK');
    return;
  }
  await testExport(1080,1920,true,385);
  await click('#play');await page.waitForTimeout(550);await click('#play');
  assert(+await page.inputValue('#seek')>0);
  await slide('#seek',100);
  await page.screenshot({path:join(dir,'stack.png')});
  await click('#aspect button:first-child');
  await page.evaluate(()=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File(['abc'],'unused.mp3',{type:'audio/mpeg'}));
    document.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer}));
  });
  assert(await page.isChecked('#musicOn'));
  assert.equal(await page.getAttribute('#seek','max'),'385');
  assert(await page.isVisible('#track'));
  const files=await page.locator('.tile canvas').evaluateAll(nodes=>nodes.slice(0,4).map(c=>c.toDataURL().split(',')[1]));
  await click('#clear');await click('#confirm .primary');await page.waitForSelector('#empty');
  await page.setInputFiles('#images',files.map((data,i)=>({name:i+'.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')})));
  await wait();
  assert.equal(await page.locator('.tile').count(),4);
  await page.locator('.tile').first().press('ArrowRight');
  assert((await page.locator('.tile').nth(1).getAttribute('aria-label')).endsWith('0.png'));
  await click('#play');await page.waitForTimeout(350);await click('#play');
  async function testExport(w,h,sound,frames){
   await click('#export');
   await page.waitForFunction(()=>document.querySelector('#progress').hidden,null,{timeout:180000});
   console.log(await page.innerText('#busy'));
   assert(await page.isVisible('#save'));
   const [dl]=await Promise.all([page.waitForEvent('download'),click('#save')]);
   const output=join(dir,(process.env.CAPTIONS_ONLY?'edge-':process.env.LIMIT_ONLY?'12-':sound?(h===1920?'check-':''):'silent-')+dl.suggestedFilename());
   await dl.saveAs(output);
   const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-show_format','-of','json',output]));
   const video=probe.streams.find(x=>x.codec_type==='video'),audio=probe.streams.find(x=>x.codec_type==='audio');
   console.log(w,h,video.codec_name,audio?.codec_name,video.nb_read_frames,probe.format.duration);
   assert.deepEqual([video.width,video.height,+video.nb_read_frames,!!audio],[w,h,frames,sound]);
   assert(Math.abs(+probe.format.duration-frames/24)<.08);
   const raw=execFileSync('ffmpeg',['-v','error','-i',output,'-frames:v','22','-vf','scale=90:160','-pix_fmt','gray','-f','rawvideo','-']);
   assert.equal(raw.length,22*14400);
   for(let f=1;f<=21;f++){
     let delta=0;
     for(let k=0;k<14400;k++)delta+=Math.abs(raw[k]-raw[k+14400*f]);
     assert(f<21?delta/14400<1:delta/14400>5,'Unexpected opening at frame '+f);
   }
   if(sound){
     const pcm=execFileSync('ffmpeg',['-v','error','-i',output,'-vn','-ac','1','-f','s16le','-'],{maxBuffer:4e6});
     assert(pcm.length>frames/24*90000);
     assert(pcm.readInt16LE(62120)!==0);
   }
   await click('#cancel');
  }
  await testExport(1080,1920,true,385);
  await click('#musicOn');assert(await page.isDisabled('#volume'));
  await click('#aspect button:last-child');
  await testExport(1080,1080,false,385);

  await click('#export');await click('#cancel');await wait();
  await click('#clear');await click('#confirm .primary');
  await page.waitForSelector('#empty');
  assert(await page.isDisabled('#export'));
  assert.deepEqual(errors,[]);
  console.log('OK');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
