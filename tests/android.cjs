const {chromium,devices}=require('playwright-core');
const {resolve,join}=require('node:path');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const dir=resolve('tests/results');
const url=process.env.PREVIEW_URL||'https://example.test/editor/';

async function checkPhoneSave(page,format,uk){
  const tap=()=>page.tap('#phoneSave');
  assert.equal(await page.innerText('#phoneSave'),uk?'Вибрати папку':'Choose a folder');
  assert.equal(await page.innerText('#save'),uk?'Завантажити відео':'Download video');
  await page.screenshot({path:join(dir,'phone-save-'+format+'.png')});
  await tap();
  assert.match(await page.innerText('#saveHint'),uk?/Папку не вибрано.*Завантажити відео/:/No folder selected.*Download video/);
  assert(await page.isVisible('#save'));
  assert.equal(await page.evaluate(()=>window.pickerActive),true);
  const options=await page.evaluate(()=>window.pickerOptions);
  assert.equal(options.startIn,'downloads');
  assert.equal(options.suggestedName,'my2026moments-1080x1920.'+format);
  assert.deepEqual(options.types[0].accept,{['video/'+format]:['.'+format]});
  await page.evaluate(()=>window.saveMode='fail');
  await tap();
  await page.waitForFunction(()=>!document.querySelector('#phoneSave').disabled);
  assert.match(await page.innerText('#saveHint'),uk?/Не вдалося зберегти/:/Could not save/);
  assert(await page.isVisible('#save'));
  await page.evaluate(()=>window.saveMode='write');
  await tap();
  await page.waitForFunction(()=>!!window.finishWrite||!document.querySelector('#phoneSave').disabled);
  assert.equal(await page.innerText('#saveHint'),uk?'Зберігаємо відео…':'Saving video…');
  assert(await page.isDisabled('#phoneSave'));
  await page.evaluate(()=>window.finishWrite());
  await page.waitForSelector('#saveHint.saved');
  assert.equal(await page.innerText('#saveHint'),(uk?'Відео збережено':'Video saved')+' ✓ · recap.'+format);
  assert(await page.evaluate(async()=>{
    const written=new Uint8Array(await (await window.outputHandle.getFile()).arrayBuffer());
    const source=new Uint8Array(await (await fetch(document.querySelector('#save').href)).arrayBuffer());
    return written.length>10000&&written.length===source.length&&written.every((v,i)=>v===source[i]);
  }));
  assert(await page.isEnabled('#cancel'));
  await page.screenshot({path:join(dir,'phone-saved-'+format+'.png')});
}

async function check(browser,locale,format){
  const page=await browser.newPage({...devices['Pixel 7'],locale,deviceScaleFactor:1,acceptDownloads:true});
  if(!process.env.PREVIEW_URL)await page.route(url,route=>route.fulfill({path:'my2026moments.html',contentType:'text/html'}));
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(format=>{
    // Replace the native chooser, but write the exported blob to an actual file
    // in this temporary browser context's origin-private file system.
    window.saveMode='cancel';
    window.showSaveFilePicker=async options=>{
      window.pickerOptions=options;
      window.pickerActive=navigator.userActivation.isActive;
      if(window.saveMode==='cancel')throw new DOMException('Cancelled','AbortError');
      const root=await navigator.storage.getDirectory();
      const file=window.outputHandle=await root.getFileHandle('recap.'+format,{create:true});
      return {name:file.name,async createWritable(){
        const stream=await file.createWritable();
        return {write:b=>stream.write(b),abort:()=>stream.abort(),async close(){
          if(window.saveMode==='fail')throw new DOMException('Full','QuotaExceededError');
          await new Promise(resolve=>window.finishWrite=resolve);
          await stream.close();
        }};
      }};
    };
    // Simulate file sharing support and a device with only a VP8 video encoder.
    if(format==='webm'){
      const supports=VideoEncoder.isConfigSupported.bind(VideoEncoder);
      VideoEncoder.isConfigSupported=config=>config.codec==='vp8'?supports(config):Promise.resolve({supported:false,config});
    }
    Object.defineProperty(navigator,'canShare',{value:({files})=>format==='mp4'&&files.length===1});
    Object.defineProperty(navigator,'share',{value:async({files})=>{
      if(window.rejectShare)throw new DOMException('Unavailable','NotAllowedError');
      window.shared=[files[0].type,files[0].size,navigator.userActivation.isActive];
    }});
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(...args){
      if(this.context instanceof AudioContext&&args[0]===this.context.destination){
        window.meter=this.context.createAnalyser();
        connect.call(this,window.meter);
      }
      return connect.apply(this,args);
    };
  },format);
  await page.goto(url,{timeout:60000});
  await page.waitForSelector('#welcome:visible');
  const uk=locale==='uk-UA';
  assert.equal(await page.getAttribute('html','lang'),uk?'uk':'en');
  assert.equal(await page.innerText('#export'),uk?'Експортувати':'Export');
  assert.equal(await page.innerText('#welcomeTitle'),uk?'Твій рік у 12 кадрах':'Your year in 12 frames');
  assert.equal(await page.inputValue('#left'),'my 2026');
  assert.equal(await page.inputValue('#right'),'in moments');
  await page.tap('#welcomeClose');
  const addLabel=uk?'Додати фото або відео':'Add photos or videos';
  assert.equal(await page.innerText('#empty span'),addLabel);
  assert.equal(await page.innerText('#add'),addLabel);
  assert(await page.isVisible('#browseFiles'));
  assert.equal(await page.locator('input[capture]').count(),0);
  const choose=async(selector,id)=>{
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.tap(selector)]);
    assert.equal(await picker.element().getAttribute('id'),id);
    assert(picker.isMultiple());
    return picker;
  };
  assert(await page.evaluate(()=>document.querySelector('#player').getBoundingClientRect().bottom<=innerHeight));
  if(!uk){
    const text=await page.evaluate(()=>[document.title,document.body.textContent,
      ...[...document.querySelectorAll('[aria-label],[title],[placeholder]')].flatMap(el=>[el.getAttribute('aria-label'),el.title,el.placeholder])].join(' '));
    assert.doesNotMatch(text,/\p{Script=Cyrillic}/u);
  }
  if(!format){
    await page.evaluate(()=>{window.showOpenFilePicker=undefined});
    const fallback=await choose('#browseFiles','fileBrowser');
    await fallback.setFiles(require('./photos.cjs').photos(1));
    await page.waitForSelector('.tile.active');
    const add=await choose('#add','images');
    assert.equal(await add.element().getAttribute('accept'),'image/*,video/*');
    await add.setFiles(require('./photos.cjs').photos(1));
    await page.waitForSelector('.tile:nth-child(2)');
    await page.evaluate(()=>{
      window.showOpenFilePicker=async options=>{
        window.fileOptions=options;
        const blob=await new Promise(resolve=>document.querySelector('.tile canvas').toBlob(resolve));
        return [{getFile:async()=>new File([blob],'selected.png',{type:'image/png'})}];
      };
    });
    await page.tap('#browseFiles');
    await page.waitForSelector('.tile:nth-child(3)');
    assert.deepEqual(await page.evaluate(()=>window.fileOptions),{multiple:true,startIn:'pictures'});
    assert.match(await page.getAttribute('.tile:nth-child(3)','aria-label'),/selected.png/);
    assert.deepEqual(errors,[]);
    console.log('Media input, Android document picker and legacy file input OK');
    await page.close();
    return;
  }
  assert(await page.isDisabled('#export'));
  const gallery=await choose('#empty','images');
  assert.equal(await gallery.element().getAttribute('accept'),'image/*,video/*');
  await gallery.setFiles([
    {name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(join(dir,'android-input.mp4'))},
    ...require('./photos.cjs').photos(1)
  ]);
  await page.waitForSelector('#clip:visible');
  assert.equal(await page.locator('#clip input[type=range],#silent').count(),0);
  assert.equal(await page.innerText('#count'),'2 / 12');
  assert.match(await page.innerText('#clipDuration'),uk?/^У кадрі /:/^On screen for /);
  await page.tap('#play');
  await page.waitForFunction(()=>{
    const data=new Float32Array(512);
    window.meter?.getFloatTimeDomainData(data);
    return data.some(x=>Math.abs(x)>.002);
  });
  assert.equal(await page.getAttribute('#play','aria-label'),uk?'Призупинити':'Pause');
  await page.tap('#play');
  await page.tap('#export');
  await page.waitForSelector('#progress[hidden]',{state:'attached',timeout:180000});
  assert.equal(await page.innerText('#status'),uk?'Відео готове':'Your video is ready',await page.innerText('#busy'));
  assert.equal(await page.isVisible('#photosSave'),format==='mp4');
  if(format==='mp4'){
    assert(!await page.isVisible('#phoneSave'));
    assert.equal(await page.innerText('#photosSave'),uk?'Поділитися відео':'Share video');
    await page.tap('#photosSave');
    assert(!await page.isVisible('#phoneSave'));
    await page.evaluate(()=>window.rejectShare=true);
    await page.tap('#photosSave');
    assert(!await page.isVisible('#photosSave'));
  }
  await checkPhoneSave(page,format,uk);
  const [dl]=await Promise.all([page.waitForEvent('download'),page.tap('#save')]);
  assert.match(await page.innerText('#saveHint'),uk?/Запит надіслано/:/Download requested/);
  assert(!await page.isVisible('#saveHint.saved'));
  assert.equal(await page.innerText('#save'),uk?'Завантажити відео':'Download video');
  assert.equal(dl.suggestedFilename(),'my2026moments-1080x1920.'+format);
  const file=join(dir,'android.'+format);
  await dl.saveAs(file);
  if(format==='mp4')assert.deepEqual(await page.evaluate(()=>window.shared),['video/mp4',fs.statSync(file).size,true]);
  const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',file]));
  const video=streams.find(s=>s.codec_type==='video');
  assert.deepEqual([video.width,video.height,+video.nb_read_frames],[1080,1920,385]);
  assert.equal(streams.find(s=>s.codec_type==='audio').codec_name,format==='mp4'?'aac':'opus');
  assert.deepEqual(errors,[]);
  console.log(locale,format,video.codec_name,'preview, audio and download OK');
  await page.close();
}

async function run(){
  fs.mkdirSync(dir,{recursive:true});
  execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=s=320x240:r=24:d=2',
    '-f','lavfi','-i','sine=frequency=900:duration=2','-c:v','libx264','-c:a','aac',join(dir,'android-input.mp4')]);
  const browser=await chromium.launch({channel:'chrome'});
  try{
    await check(browser,'en-US',null);
    await check(browser,'uk-UA','mp4');
    await check(browser,'pl-PL','webm');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
