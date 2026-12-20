const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve,join}=require('node:path');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const dir=resolve('tests/results');
fs.mkdirSync(dir,{recursive:true});
const ff=(...args)=>execFileSync('ffmpeg',['-v','error','-y',...args],{maxBuffer:16e6});
const clip=join(dir,'motion.mp4');
ff('-f','lavfi','-i','testsrc2=s=640x360:r=30:d=3','-f','lavfi','-i','sine=frequency=997:sample_rate=48000:duration=3','-c:v','libx264','-preset','ultrafast','-c:a','aac',clip);
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({locale:'uk-UA',viewport:{width:1366,height:900},acceptDownloads:true});
 const errors=[];
 page.setDefaultTimeout(12000);
 page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
 page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log(m.text().slice(0,350))});
 page.on('request',r=>{if(r.url().startsWith('http'))errors.push('Network request')});
 const click=sel=>page.locator(sel).click();
 const wait=async()=>page.locator('#busy').waitFor({state:'hidden'});
 const slide=(id,n)=>page.locator(id).evaluate((e,n)=>{e.value=n;e.dispatchEvent(new Event('input'))},n);
 const count=async()=>Number(await page.getAttribute('#seek','max'));
 async function exportFile(name){
   const expected=await count();
   await click('#export');
   await page.waitForFunction(()=>document.querySelector('#progress').hidden,null,{timeout:180000});
   console.log(name,await page.innerText('#busy'));
   assert(await page.isVisible('#save'));
   const [dl]=await Promise.all([page.waitForEvent('download'),click('#save')]);
   const output=join(dir,name+'.mp4');
   await dl.saveAs(output);
   await click('#cancel');
   const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-show_format','-of','json',output]));
   const video=probe.streams.find(x=>x.codec_type==='video'),audio=probe.streams.find(x=>x.codec_type==='audio');
   assert.equal(+video.nb_read_frames,expected);
   assert.deepEqual([video.width,video.height],[1080,1920]);
   assert.equal(audio?.codec_name,'aac');
   assert(Math.abs(+probe.format.duration-expected/24)<.08);
   return output;
 }
 try{
   await page.goto(pathToFileURL(resolve('Plivka.html')).href);
   await page.waitForSelector('.tile.active');
   await page.keyboard.press('Escape');
   await page.locator('#welcome').waitFor({state:'hidden'});
   assert(await page.isChecked('#musicOn'));
   assert.equal(await count(),385);
   if(!process.env.VIDEOS_ONLY){
     const photos=await page.locator('.tile canvas').evaluateAll(nodes=>nodes.slice(0,3).map(c=>c.toDataURL().split(',')[1]));
     const files=Array.from({length:11},(_,i)=>({name:i+'.png',mimeType:'image/png',buffer:Buffer.from(photos[i%photos.length],'base64')}));
     files.splice(1,0,{name:'Рух.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(clip)});
     await page.setInputFiles('#images',files);await wait();
     console.log('items',await page.locator('.tile').count(),await page.innerText('#notice'));
     assert.equal(await page.locator('.tile').count(),12);
     assert.equal(await page.locator('.video').count(),1);
     await click('.tile.video');assert(await page.isVisible('#level'));
     await page.fill('#trim','0.5');await page.locator('#trim').press('Tab');
     await page.fill('#end','2.5');await page.locator('#end').press('Tab');
     console.log('frames',await count());
     assert.equal(await count(),385);
     await slide('#seek',31);assert(await page.isVisible('#clip'));
     await slide('#seek',32);assert(!await page.isVisible('#clip'));
     await slide('#seek',1);await click('#play');await page.waitForTimeout(850);await click('#play');
     await page.waitForTimeout(250);
     await page.screenshot({path:join(dir,'mixed.png'),fullPage:true});
     await page.setViewportSize({width:390,height:844});
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     await page.screenshot({path:join(dir,'mixed-mobile.png'),fullPage:true});
     await page.setViewportSize({width:1366,height:900});
     await click('#aspect button:first-child');
     const file=await exportFile('mixed-12-1080p');
     const pcm=ff('-i',file,'-vn','-ar','48000','-ac','1','-f','f32le','-');
     function spectrum(time){
       let a=0,b=0,sq=0;
       for(let i=0;i<9600;i++){
         const x=pcm.readFloatLE((Math.round(48000*time)+i)*4);
         const phase=2*Math.PI*997*i/48000;
         a+=x*Math.sin(phase);b+=x*Math.cos(phase);sq+=x*x;
       }
       return {rms:Math.sqrt(sq/9600),tone:2*Math.hypot(a,b)/9600};
     }
     const during=spectrum(.8),tail=spectrum(2.24),after=spectrum(6);
     console.log({during,tail,after});
     assert(during.tone>.07&&tail.tone>.025&&tail.tone<during.tone*.46&&after.tone<.01&&after.rms>.02);
     // Same pose on frames 52 and 53. Only the nested clip moves after looping.
     const frames=ff('-ss','2.15','-i',file,'-frames:v','2','-vf','scale=360:480','-f','rawvideo','-pix_fmt','gray','-');
     let changed=0;
     for(let i=0;i<360*480;i++)if(Math.abs(frames[i+360*480]-frames[i])>10)changed++;
     console.log('moving pixels',changed);assert(changed>50&&changed<13000);

     await click('#musicOn');await click('.tile.video');await slide('#level',55);
     const original=await exportFile('original-sound-12');
     const raw=ff('-i',original,'-vn','-ar','48000','-ac','1','-f','f32le','-');
     function peak(time){
       let max=0;
       for(let i=Math.round(48000*time);i<48000*time+4800;i++)max=Math.max(max,Math.abs(raw.readFloatLE(i*4)));
       return max;
     }
     assert(peak(5.4)>.001&&peak(5.7)<.0001);
     await page.reload();
     await page.waitForSelector('.tile.active');
   }
   const long=join(dir,'motion-long.mp4');
   ff('-f','lavfi','-i','testsrc2=s=320x240:r=24:d=24','-f','lavfi','-i','sine=frequency=773:sample_rate=48000:duration=24','-c:v','libx264','-preset','veryfast','-c:a','aac',long);
   const videos=Array.from({length:12},(_,i)=>({name:'test'+i+'.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(i%2?clip:long)}));
   await page.setInputFiles('#images',videos);await wait();
   assert.equal(await page.locator('.tile.video').count(),12);
   assert.equal(await count(),385);
   await page.fill('#trim','17.1');await page.locator('#trim').press('Tab');await wait();
   assert.equal(await page.inputValue('#trim'),'17.10');
   assert.equal(await count(),385);
   await slide('#seek',0);await click('#play');
   await page.waitForFunction(()=>document.querySelector('#seek').value>=106);
   await click('#play');
   await slide('#seek',216);await page.waitForTimeout(300);
   await slide('#seek',135);await page.waitForTimeout(300);
   assert.equal(await page.locator('.tile.active').getAttribute('aria-label'),'Відео 6 test5.mp4');
   assert.equal(await page.isVisible('#notice'),false);
   const allVideos=await exportFile('videos-12-1080p');
   const audio=ff('-i',allVideos,'-vn','-ar','48000','-ac','1','-f','f32le','-');
   let re=0,im=0;
   for(let i=24000;i<33600;i++){
     const x=audio.readFloatLE(i*4),phase=2*Math.PI*773*i/48000;
     re+=x*Math.cos(phase);im+=x*Math.sin(phase);
   }
   assert(2*Math.hypot(re,im)/9600>.025,'Expected sound after trimming past 16 seconds');
   assert.deepEqual(errors,[]);
   console.log('Mixed tests OK');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
