import {createIcons,createElement,LockKeyhole,Download,ImagePlus,SkipBack,Play,Pause,SkipForward,Maximize,Minimize,Trash2,Plus,GripHorizontal,Ratio,Type,Music2,X,Volume2,ArrowRight} from 'lucide';
import {FPS,dimensions,timeline,draw} from './scene.js';
import {photo,soundtrack,encode} from './media.js';
import {clip,Frames,release} from './clips.js';
import trackUrl from '../Plivka-track-trimmed.wav';
import {t} from './language.js';
createIcons({nameAttr:'data-icon',icons:{LockKeyhole,Download,ImagePlus,SkipBack,Play,SkipForward,Maximize,Minimize,Trash2,Plus,GripHorizontal,Ratio,Type,Music2,X,Volume2,ArrowRight}});
const $=id=>document.getElementById(id);
// Keep the opening viewport height when browser toolbars move during scroll.
// A width change (e.g. rotation) starts a new measurement.
let layoutWidth;
function sizePreview(){
  if(layoutWidth===window.innerWidth)return;
  layoutWidth=window.innerWidth;
  const height=window.visualViewport?.height||window.innerHeight;
  document.documentElement.style.setProperty('--opening-height',Math.floor(height)+'px');
}
sizePreview();
window.addEventListener('resize',sizePreview);
const MAX_ITEMS=12;
const appleMobile=/iPhone|iPad|iPod/.test(navigator.userAgent)||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const android=/Android/i.test(navigator.userAgent);
const instagramAndroid=android&&/Instagram/i.test(navigator.userAgent);
if(android){
  // Keep the download link first, with sharing or folder selection as optional actions.
  $('busy').classList.add('android');
  $('phoneSave').before($('save'));
  $('photosSave').className='soft';
}
const ctx=$('preview').getContext('2d',{alpha:false});
let items=[],frame=0,aspect=document.querySelector('#aspect [aria-pressed=true]').textContent.trim(),music=null;
let clock=timeline([]),active=-1,playing=false,raf,context,voice,abort,url,noticeTimer;
let nativeTrack,previousSession,playId=0;
// Keep only the latest Android export in this tab. Never persist personal media.
let lastExport=null;
const schedule=()=>timeline(items);
const soundtrackOn=()=>$('musicOn').checked?music:null;
const labels=()=>[$('left').value.trim(),$('right').value.trim()];
const volume=()=>Number($('volume').value)/100;
const modal=()=>$('busy').open||$('confirm').open||$('welcome').open;
function welcome(){
  const key='my2026inmoments:welcome';
  try{if(localStorage.getItem(key))return}catch{}
  const dialog=$('welcome');
  const instagram=$('instagram'), confirm=$('startEditing');
  const pendingKey=key+':instagram';
  const events=new AbortController();
  // A return from Instagram only reveals the manual confirmation.
  function returned(){
    if(document.hidden||!dialog.open)return;
    events.abort();
    instagram.hidden=true;
    $('welcomeMessage').textContent=t('Дякую за підтримку! Натисни «Я підписався», щоб перейти до редактора.','Thanks for your support! Tap “I followed you” to open the editor.');
    confirm.hidden=false;
    confirm.focus({preventScroll:true});
  }
  function waitForReturn(){
    const options={signal:events.signal};
    window.addEventListener('focus',returned,options);
    window.addEventListener('pageshow',returned,options);
    document.addEventListener('visibilitychange',returned,options);
  }
  instagram.onclick=()=>{
    try{sessionStorage.setItem(pendingKey,'opened')}catch{}
    waitForReturn();
  };
  $('welcomeClose').onclick=confirm.onclick=()=>dialog.close();
  dialog.onclose=()=>{
    events.abort();
    try{sessionStorage.removeItem(pendingKey)}catch{}
    try{localStorage.setItem(key,'dismissed')}catch{}
  };
  dialog.showModal();
  // Mobile browsers may reload the tab after opening the Instagram app.
  let returning=false;
  try{returning=sessionStorage.getItem(pendingKey)==='opened'}catch{}
  if(returning){
    if(document.hidden)waitForReturn();
    else returned();
  }
}
function notify(text){
  clearTimeout(noticeTimer);
  $('notice').textContent=text;
  $('notice').hidden=false;
  noticeTimer=setTimeout(()=>$('notice').hidden=true,4800);
}
function fill(input){
  input.style.setProperty('--fill',(input.value-input.min)/(input.max-input.min)*100+'%');
}
function time(seconds){
  const s=Math.floor(seconds);
  const main=[Math.floor(s/60),s%60].map(x=>String(x).padStart(2,'0')).join(':');
  return clock.frames<FPS && clock.frames>0 ? main+t(',','.')+Math.floor(seconds*10)%10 : main;
}
const decoder=new Frames(true);
let pending=null,decoding=false,version=0;
async function previewVideo(){
  if(decoding)return;
  decoding=true;
  try{
    while(pending){
      const job=pending;
      pending=null;
      const images=job.items.map(p=>p.bitmap);
      try{
        await decoder.update(job.items,images,job.clock,job.shot,job.frame);
        if(job.version===version&&(!pending||(playing&&pending.shot.index===job.shot.index)))draw(ctx,images,job.shot,labels());
      }catch(e){
        if(job.version===version){pause();notify(t('Не вдалося прочитати кадр відео.','Could not read a video frame.'))}
      }
    }
  }finally{decoding=false}
}
function showClip(){
  const item=items[active];
  $('clip').hidden=!item?.video;
  if(!item?.video)return;
  $('clipName').textContent=item.name;
  const seconds=((clock.ends[active]-clock.starts[active])/FPS).toFixed(2);
  $('clipDuration').textContent=t(`У кадрі ${seconds.replace('.',',')} с`,`On screen for ${seconds} s`);
  $('trim').value=item.trim.toFixed(2);
  $('end').value=item.end.toFixed(2);
  $('trim').max=$('end').max=item.duration.toFixed(2);
}
for(const key of ['trim','end'])$(key).onchange=()=>{
  const item=items[active],n=$(key).valueAsNumber;
  if(!item?.video)return;
  pause();
  const value=Math.min(n,item.duration);
  if(!Number.isFinite(value)||value<0||(key==='trim'?item.end-value:value-item.trim)<1/FPS){
    notify(t('Кінець фрагмента має бути пізніше за початок.','The clip must end after its start time.'));showClip();return;
  }
  item[key]=value;
  decoder.clear();version++;
  frame=schedule().starts[active];
  settings();showClip();
};
function paint(){
  const shot=clock.at(frame);
  if(items.slice(shot.first,shot.index+1).some(p=>p.video)){
    pending={items:[...items],shot,clock,frame:Math.min(frame,clock.frames-1),version};
    previewVideo();
  }else{
    version++;pending=null;
    if(decoder.state.size)decoder.clear();
    if(items.length)draw(ctx,items.map(p=>p.bitmap),shot,labels());
  }
  if(active!==shot.index && items.length){
    const strip=$('strip');
    strip.children[active]?.classList.remove('active');
    active=shot.index;
    showClip();
    const tile=strip.children[active];
    tile.classList.add('active');
    const rect=tile.getBoundingClientRect(), box=strip.getBoundingClientRect();
    if(rect.right>box.right||rect.left<box.left)strip.scrollLeft+=rect.left-box.left-box.width/2+rect.width/2;
    if(rect.bottom>box.bottom||rect.top<box.top)strip.scrollTop+=rect.top-box.top-box.height/2+rect.height/2;
  }
  $('now').textContent=time(frame/FPS);
  $('seek').value=frame;
  fill($('seek'));
}
function settings(){
  lastExport=null;
  clock=schedule();
  frame=Math.min(clock.frames,frame);
  $('total').textContent=time(clock.frames/FPS);
  $('seek').max=clock.frames||1;
  fill($('volume'));
  document.querySelector('main').dataset.format=aspect;
  const [w,h]=dimensions(aspect,720);
  if(ctx.canvas.width!==w||ctx.canvas.height!==h){
    ctx.canvas.width=w;ctx.canvas.height=h;
  }
  paint();
}
function setIcon(btn,icon,title){
  btn.replaceChildren(createElement(icon));
  btn.title=title;
  btn.setAttribute('aria-label',title);
}
function pause(){
  if(!playing)return;
  playing=false;
  playId++;
  cancelAnimationFrame(raf);
  if(voice){voice.stop();voice=null}
  if(previousSession!==undefined){
    try{navigator.audioSession.type=previousSession}catch{}
    previousSession=undefined;
  }
  setIcon($('play'),Play,t('Відтворити','Play'));
}
function requestPlayback(){
  // Tell iOS that the user is starting media, rather than playing a UI sound.
  try{
    const session=navigator.audioSession;
    if(!session)return false;
    previousSession=session.type;
    session.type='playback';
    return session.type==='playback';
  }catch{return false}
}
function nativeVolume(){
  nativeTrack.muted=volume()===0;
  nativeTrack.volume=volume();
}
function startNative(offset){
  // The bundler's audio/wave data URL is rejected by some media elements.
  nativeTrack??=new Audio(trackUrl.replace('data:audio/wave;','data:audio/wav;'));
  nativeVolume();
  nativeTrack.currentTime=offset;
  voice={stop:()=>nativeTrack.pause(),setVolume:nativeVolume};
  return nativeTrack.play();
}
function startAudio(){
  const playback=requestPlayback();
  const offset=frame/FPS;
  if(!music||!window.AudioContext||(!playback&&appleMobile))return startNative(offset);
  if(!context||context.state==='closed'){
    context=new AudioContext();
    context.onstatechange=()=>{
      if(context.state==='interrupted'&&playing)pause();
    };
  }
  // Start playback inside the original tap handler.
  const resumed=context.resume();
  voice=soundtrack(context,clock,music,offset,volume());
  return resumed;
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
window.addEventListener('pagehide',pause);
async function toggle(){
  if(!items.length||modal())return;
  if(playing)return pause();
  if(frame>=clock.frames){frame=0;paint()}

  playing=true;
  const id=++playId;
  setIcon($('play'),Pause,t('Призупинити','Pause'));
  if($('musicOn').checked){
    let timeout;
    try{
      await Promise.race([startAudio(),new Promise((_,reject)=>{timeout=setTimeout(reject,4000)})]);
    }catch{
      if(playId===id){
        pause();
        if(!music){
          $('musicOn').checked=false;
          $('volume').disabled=true;
          notify(t('Браузер не відтворив музику. Натисніть ▶ для перегляду без неї.','Your browser could not play the music. Tap ▶ to preview without music.'));
        }else{
          notify(t('Не вдалося запустити звук. Натисніть ▶ ще раз.','Audio could not start. Tap ▶ again.'));
        }
      }
      return;
    }finally{clearTimeout(timeout)}
    if(playId!==id)return;
  }
  const from=performance.now()-frame*1000/FPS;
  function tick(t){
    if(!playing)return;
    const next=Math.max(0,Math.min(clock.frames,Math.floor((t-from)*FPS/1000)));
    if(next!==frame){frame=next;paint()}
    if(frame===clock.frames)pause();
    else raf=requestAnimationFrame(tick);
  }
  raf=requestAnimationFrame(tick);
}
function jump(i){
  pause();
  frame=clock.jump(Math.max(0,Math.min(items.length-1,i)));
  paint();
}
$('back').onclick=()=>jump(active-1);
$('next').onclick=()=>jump(active+1);
$('play').onclick=$('preview').onclick=toggle;
$('seek').oninput=()=>{pause();frame=Number($('seek').value);paint()};
$('volume').oninput=()=>{
  lastExport=null;
  fill($('volume'));
  if(voice?.gain)voice.gain.gain.value=volume();
  voice?.setVolume?.();
};

$('musicOn').onchange=()=>{
  lastExport=null;
  const running=playing;
  pause();
  $('volume').disabled=!$('musicOn').checked;
  if(running)toggle();
};
$('left').oninput=$('right').oninput=()=>{lastExport=null;paint()};
const formats=[...$('aspect').children];
for(const btn of formats)btn.onclick=()=>{
  formats.forEach(b=>b.setAttribute('aria-pressed',String(btn===b)));
  aspect=btn.textContent.trim();
  settings();
};
function fullIcon(){
  const full=document.fullscreenElement||$('player').classList.contains('expanded');
  setIcon($('full'),full?Minimize:Maximize,full?t('Згорнути','Exit full screen'):t('На весь екран','Full screen'));
}
$('full').onclick=async()=>{
  if(document.fullscreenElement)return document.exitFullscreen();
  try{await $('player').requestFullscreen()}
  catch{$('player').classList.toggle('expanded');fullIcon()}
};
document.onfullscreenchange=fullIcon;
document.addEventListener('keydown',e=>{
  if(modal()||e.target.matches('input,textarea'))return;
  if(e.key==='Escape'){$('player').classList.remove('expanded');fullIcon()}
  if(e.code==='Space'&&!e.target.matches('button')){e.preventDefault();toggle()}
});

function reorder(from,to){
  if(to<0||to>=items.length||to===from)return;
  pause();
  items.splice(to,0,items.splice(from,1)[0]);
  rebuild(to);
  $('strip').children[to].focus({preventScroll:true});
}
let drag=-1;
function remove(i){
  pause();
  release(items.splice(i,1)[0]);
  rebuild(Math.min(i,items.length-1));
}
function makeThumbnail(bitmap){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=200;
  const side=Math.min(bitmap.width,bitmap.height);
  canvas.getContext('2d').drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,200,200);
  return canvas;
}
function thumbnail({thumb,name,video,duration},index){
  const tile=document.createElement('button');
  tile.className='tile';
  tile.title=name+t(' · Стрілки для переміщення, Delete для видалення',' · Use the arrow keys to move and Delete to remove');
  tile.setAttribute('aria-label',(video?t('Відео ','Video '):t('Фото ','Photo '))+(index+1)+' '+name);
  tile.draggable=true;
  const number=document.createElement('small');
  number.textContent=index+1;
  if(video){tile.classList.add('video');number.replaceChildren(createElement(Play),time(duration))}
  const del=document.createElement('span');
  del.append(createElement(X));
  del.title=t('Видалити кадр','Remove frame');
  tile.append(thumb,number,del);
  tile.onclick=e=>del.contains(e.target)?remove(index):jump(index);
  tile.onkeydown=e=>{
    if(['Delete','Backspace'].includes(e.key)){e.preventDefault();remove(index)}
    if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();reorder(index,index+(e.key==='ArrowLeft'?-1:1))}
  };
  tile.ondragstart=e=>{
    pause();drag=index;e.dataTransfer.setData('text/plain',String(index));e.dataTransfer.effectAllowed='move';
  };
  tile.ondragover=e=>{
    if(drag<0)return;
    e.preventDefault();
    tile.classList.add('over');
  };
  tile.ondragleave=()=>tile.classList.remove('over');
  tile.ondrop=e=>{
    if(drag<0)return;
    e.preventDefault();tile.classList.remove('over');reorder(drag,index);drag=-1;
  };
  tile.ondragend=()=>{drag=-1;document.querySelectorAll('.over').forEach(t=>t.classList.remove('over'))};
  return tile;
}
const strip=$('strip');
let held,origin,target;
function endTouch(){
  clearTimeout(held);
  target?.classList.remove('over');
  origin=target=null;
}
strip.addEventListener('touchstart',e=>{
  endTouch();
  const tile=e.target.closest('.tile');
  if(tile)held=setTimeout(()=>{origin=tile;tile.classList.add('over');target=tile},350);
},{passive:true});
strip.addEventListener('touchmove',e=>{
  if(!origin){clearTimeout(held);return}
  e.preventDefault();
  const finger=e.touches[0],box=strip.getBoundingClientRect();
  if(finger.clientX>box.right-20)strip.scrollLeft+=12;
  if(finger.clientX<box.left+20)strip.scrollLeft-=12;
  target?.classList.remove('over');
  target=document.elementFromPoint(finger.clientX,finger.clientY)?.closest('.tile');
  target?.classList.add('over');
},{passive:false});
strip.addEventListener('touchend',()=>{
  if(origin&&target)reorder([...strip.children].indexOf(origin),[...strip.children].indexOf(target));
  endTouch();
});
strip.ontouchcancel=endTouch;
strip.oncontextmenu=e=>e.preventDefault();
function rebuild(selected=0){
  decoder.clear();pending=null;version++;
  $('clip').hidden=true;

  active=-1;
  strip.replaceChildren(...items.map(thumbnail));
  const empty=!items.length;
  const full=items.length>=MAX_ITEMS;
  $('count').textContent=items.length+' / '+MAX_ITEMS;
  $('add').disabled=full;
  $('browseFiles').hidden=!android||full;
  strip.classList.toggle('dense',items.length>10);
  $('monthHint').textContent=full?t('Щоб додати інший кадр, видаліть один із наявних.','Remove a frame to add another one.'):t('До 12 кадрів — по одному на місяць','Up to 12 frames, one per month');
  $('empty').hidden=!empty;
  $('preview').hidden=empty;
  strip.hidden=empty;
  $('reorderHint').hidden=items.length<2;
  for(const id of ['clear','export','play','back','next','seek','full'])$(id).disabled=empty;
  frame=schedule().jump(Math.max(0,selected));
  settings();
}
$('clear').onclick=()=>{pause();$('confirm').showModal()};
$('confirm').onclose=()=>{
  if($('confirm').returnValue!=='yes')return;
  $('confirm').returnValue='no';
  items.forEach(release);
  items=[];rebuild();
};
function busy(title){
  hidePickerWait();
  pause();
  abort=new AbortController();
  $('status').textContent=title;
  $('details').textContent='';
  $('save').hidden=true;
  $('save').textContent=t('Зберегти відео','Save video');
  $('saveHint').classList.remove('feedback','saved');
  $('phoneSave').hidden=$('photosSave').hidden=$('saveHint').hidden=true;
  $('cancel').textContent=t('Скасувати','Cancel');
  $('progress').hidden=false;
  $('progress').removeAttribute('value');
  $('busy').showModal();
  return abort.signal;
}
function finish(){
  abort=null;
  $('busy').close();
}
function cancel(){
  if($('busy').classList.contains('clean'))return stopCleanPlayback();
  if($('phoneSave').disabled)return;
  if(abort){
    abort.abort();
    $('status').textContent=t('Скасовуємо…','Cancelling…');
  }else finish();
}
$('cancel').onclick=cancel;
$('busy').oncancel=e=>{e.preventDefault();cancel()};
$('busy').onclose=()=>{
  stopCleanPlayback();
  $('saveHelp').open=false;
  $('saveHelp').hidden=true;
  $('phoneSave').onclick=null;
  $('photosSave').onclick=null;
  $('save').onclick=null;
  $('save').removeAttribute('href');
  const preview=$('savedPreview');
  if(!preview.hidden){
    preview.hidden=true;
    preview.removeAttribute('src');
    preview.load();
  }
  if(url){URL.revokeObjectURL(url);url=null}
};
function stopCleanPlayback(){
  if(!$('busy').classList.contains('clean'))return;
  const video=$('savedPreview');
  video.pause();
  $('busy').classList.remove('clean');
  video.controls=true;
  if(document.fullscreenElement===$('screenStage'))document.exitFullscreen().catch(()=>{});
  if($('busy').open)$('cleanPlay').focus();
}
$('screenStage').onclick=stopCleanPlayback;
$('savedPreview').onended=stopCleanPlayback;
$('screenStage').onfullscreenchange=()=>{
  if(!document.fullscreenElement)stopCleanPlayback();
};
$('cleanPlay').onclick=async()=>{
  const video=$('savedPreview'),stage=$('screenStage');
  video.src=$('save').href;
  video.hidden=video.controls=false;
  video.muted=false;
  $('busy').classList.add('clean');
  try{
    // The modal also fills the viewport when the in-app browser denies fullscreen.
    stage.requestFullscreen?.().catch(()=>{});
    await video.play();
  }catch{
    if(!$('busy').classList.contains('clean'))return;
    stopCleanPlayback();
    saveFeedback(t('Не вдалося запустити відео. Спробуй відтворити його в плеєрі.',
      'Could not start playback. Try playing the video in the player.'));
  }
};
function saveFeedback(message,saved=false){
  const hint=$('saveHint');
  hint.hidden=false;
  hint.classList.add('feedback');
  hint.classList.toggle('saved',saved);
  hint.textContent=message;
}
function offerPhoneSave(blob,ext){
  // Instagram can expose the API but immediately abort the native chooser.
  if(!android||instagramAndroid||typeof window.showSaveFilePicker!=='function')return;
  const button=$('phoneSave'),save=$('save'),share=$('photosSave');
  button.hidden=false;
  button.onclick=async()=>{
    // The picker must open directly from the tap, before any asynchronous work.
    button.disabled=share.disabled=$('cancel').disabled=true;
    save.hidden=true;
    let handle,writer;
    try{
      handle=await window.showSaveFilePicker({
        suggestedName:save.download,
        startIn:'downloads',
        types:[{description:t('Відео','Video')+' '+ext.toUpperCase(),accept:{['video/'+ext]:['.'+ext]}}]
      });
      saveFeedback(t('Зберігаємо відео…','Saving video…'));
      writer=await handle.createWritable();
      await writer.write(blob);
      await writer.close();
      saveFeedback(t('Відео збережено ✓','Video saved ✓')+' · '+handle.name,true);
    }catch(error){
      if(writer)await writer.abort().catch(()=>{});
      if(!handle&&error.name==='AbortError'){
        saveFeedback(t('Папку не вибрано. Натисни «Завантажити відео», щоб завантажити файл напряму.',
          'No folder selected. Tap “Download video” for a direct download.'));
      }else{
        saveFeedback(t('Не вдалося зберегти відео в цю папку. Натисни «Завантажити відео».',
          'Could not save to this folder. Tap “Download video”.'));
      }
    }finally{
      button.disabled=share.disabled=$('cancel').disabled=false;
      save.hidden=false;
    }
  };
}
function downloadRequested(){
  // The download attribute cannot report whether the browser actually saved a file.
  const save=$('save');
  if(android){
    $('status').textContent=t('Перевір «Завантаження»','Check Downloads');
    $('saveHelp').hidden=false;
    const preview=$('savedPreview');
    if(preview.hidden){
      preview.src=save.href;
      preview.hidden=false;
    }
    const alternative=!$('photosSave').hidden
      ?t('спробуй «Поділитися відео».','try “Share video”.')
      :!$('phoneSave').hidden
      ?t('натисни «Вибрати папку».','tap “Choose a folder”.')
      :t('спробуй ⋮ → «Завантажити» у плеєрі, якщо є така опція.','try ⋮ → Download in the player if available.');
    saveFeedback(t('Запит надіслано. Якщо файлу немає, ',
      'Download requested. If the file is missing, ')+alternative);
    return;
  }
  save.textContent=t('Спробувати ще раз','Try again');
  saveFeedback(t(`Запит надіслано. Шукай ${save.download} у завантаженнях браузера.`,
    `Download requested. Check your browser’s downloads for ${save.download}.`)+
    (appleMobile?t(' Відкрий його у «Файлах» → «Поділитися» → «Зберегти відео».',' Open it in Files → Share → Save Video.'):''));
}
function offerSharing(blob,ext){
  $('save').onclick=downloadRequested;
  if(appleMobile?ext!=='mp4':!android)return;
  const button=$('photosSave'),hint=$('saveHint');
  hint.hidden=false;
  if(android)$('save').textContent=t('Завантажити відео','Download video');
  if(instagramAndroid)$('saveHelp').hidden=false;
  hint.textContent=appleMobile
    ?t('Щоб додати ролик у «Фото», відкрий завантажений файл і вибери «Поділитися» → «Зберегти відео».','To add the video to Photos, open the downloaded file and choose Share → Save Video.')
    :t('Після завантаження шукай відео в папці «Завантаження».','After downloading, look for your video in Downloads.');
  let files;
  try{
    files=[new File([blob],$('save').download,{type:'video/'+ext})];
    if(!navigator.share||!navigator.canShare?.({files}))return;
  }catch{return}
  if(appleMobile)$('save').textContent=t('Завантажити файл','Download file');
  else button.textContent=t('Поділитися відео','Share video');
  button.hidden=button.disabled=false;
  const instruction=appleMobile
    ?t('У меню «Поділитися» вибери «Зберегти відео».','Choose Save Video in the share menu.')
    :hint.textContent;
  hint.textContent=instruction;
  // Open the native share sheet from a fresh tap after encoding.
  button.onclick=async function shareVideo(){
    button.disabled=true;
    hint.classList.remove('saved');
    if(android){
      $('status').textContent=t('Відео готове','Your video is ready');
      saveFeedback(t('Відкриваємо меню «Поділитися»…','Opening the share menu…'));
    }else hint.textContent=instruction;
    try{
      await navigator.share({files});
      if(android&&button.onclick===shareVideo)saveFeedback(t('Перевір відео у вибраному застосунку.','Check the video in the app you selected.'));
    }catch(error){
      if(button.onclick!==shareVideo)return;
      if(error.name==='AbortError'){
        if(android)saveFeedback(t('Передавання скасовано. Можна завантажити відео напряму.','Sharing cancelled. You can download the video directly.'));
      }else{
        if(android){
          button.hidden=true;
          offerPhoneSave(blob,ext);
          saveFeedback(t('Меню недоступне. Натисни «Завантажити відео».','Sharing is unavailable. Tap “Download video”.'));
          return;
        }
        hint.textContent=t('Не вдалося відкрити меню. Завантаж файл і відкрий його у «Файлах» → «Поділитися» → «Зберегти відео».','Could not open the share menu. Download the video, open it in Files and choose Share → Save Video.');
      }
    }finally{
      if(button.onclick===shareVideo)button.disabled=false;
    }
  };
}
async function load(files){
  if(modal()||!files.length)return;
  const isVideo=f=>f.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name);
  const images=files.filter(f=>isVideo(f)||f.type.startsWith('image/')||/\.(heic|heif|avif|webp|jpg|jpeg|png)$/i.test(f.name));
  if(!images.length)return notify(t('Виберіть фото або відео.','Choose a photo or video.'));
  const room=MAX_ITEMS-items.length;
  if(room<=0)return notify(t('Уже є 12 кадрів. Видаліть один, щоб додати інший.','You already have 12 frames. Remove one to add another.'));
  const signal=busy(t('Готуємо кадри…','Preparing frames…'));
  const staged=[],messages=[];
  let next=0,completed=0,failed=0;
  // Reserve a slot when a file starts. Only failed imports free another slot.
  const limit=()=>Math.min(images.length,room+failed);
  const hasNext=()=>!signal.aborted&&next<limit();
  function progress(){
    $('details').textContent=t(`Оброблено ${completed} з ${limit()}`,`Processed ${completed} of ${limit()}`);
    if(completed)$('progress').value=completed/limit();
  }
  async function prepare(index){
    const file=images[index];
    let item;
    try{
      item=isVideo(file)?await clip(file,signal):{file,name:file.name,bitmap:await photo(file,1152)};
      if(signal.aborted){release(item);return}
      item.thumb=makeThumbnail(item.bitmap);
      staged[index]=item;
    }catch{
      if(item)release(item);
      failed++;
    }
    completed++;
    if(!signal.aborted)progress();
  }
  // Avoid overlapping video decoders or unusually large photos on phones.
  const canPair=file=>!isVideo(file)&&file.size<=8*1024*1024;
  async function preparePhotos(){
    while(hasNext()&&canPair(images[next]))await prepare(next++);
  }
  try{
    progress();
    while(hasNext()){
      if(canPair(images[next]))await Promise.all([preparePhotos(),preparePhotos()]);
      else await prepare(next++);
    }
    signal.throwIfAborted();
    const incoming=staged.filter(Boolean);
    if(failed)messages.push(t(`Пропущено файлів — ${failed}. Спробуйте JPEG або MP4 з H.264.`,`Skipped ${failed} unsupported ${failed===1?'file':'files'}. Try JPEG or H.264 MP4.`));
    const skipped=images.length-failed-incoming.length;
    if(skipped)messages.push(t(`Ліміт — 12 кадрів. Кількість пропущених файлів — ${skipped}.`,`The limit is 12 frames. Skipped ${skipped} extra ${skipped===1?'file':'files'}.`));
    if(incoming.length){
      const start=items.length;
      items.push(...incoming);rebuild(start);
    }
    if(messages.length)notify(messages.join(' '));
  }catch(e){
    staged.forEach(release);
    if(!signal.aborted)notify(t('Не вдалося додати файли.','Could not add the files.'));
  }finally{finish()}
}
// Android's photo picker needs only media MIME types. An unknown file extension
// can make Chrome fall back to a chooser that asks for camera permission.
if(android)$('images').accept='image/*,video/*';
// iOS can fetch originals before it exposes the selection to the page.
// Keep the notice non-modal: older pickers may close without sending cancel.
let pickerTimer;
function hidePickerWait(){
  clearTimeout(pickerTimer);
  $('pickerWait').hidden=true;
}
$('hideWait').onclick=hidePickerWait;
$('images').addEventListener('cancel',hidePickerWait);
$('images').onchange=$('fileBrowser').onchange=e=>{
  hidePickerWait();
  load([...e.target.files]);
  e.target.value='';
};
$('empty').onclick=$('add').onclick=()=>{
  if(appleMobile){
    pause();
    hidePickerWait();
    pickerTimer=setTimeout(()=>{$('pickerWait').hidden=false},450);
  }
  $('images').click();
};
// A separate document picker lets users choose existing files on devices
// where Chrome still offers the camera instead of the media gallery.
$('browseFiles').onclick=async()=>{
  if(typeof window.showOpenFilePicker!=='function'){
    $('fileBrowser').click();
    return;
  }
  try{
    const handles=await window.showOpenFilePicker({multiple:true,startIn:'pictures'});
    const files=await Promise.all(handles.map(handle=>handle.getFile()));
    await load(files);
  }catch(error){
    if(error.name!=='AbortError')notify(t('Не вдалося відкрити файли. Спробуй «Додати фото або відео».',
      'Could not open files. Try “Add photos or videos”.'));
  }
};
document.addEventListener('dragover',e=>{
  if(e.dataTransfer.types.includes('Files')){e.preventDefault();$('drop').hidden=modal()}
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').hidden=true});
document.addEventListener('drop',e=>{
  e.preventDefault();$('drop').hidden=true;
  if(e.dataTransfer.files.length)load([...e.dataTransfer.files]);
});
$('export').onclick=async()=>{
  if($('musicOn').checked&&!music){
    notify(t('Браузер не може додати музику до файлу. Вимкніть музику та повторіть експорт.','Your browser cannot add music to the video. Turn off music and try exporting again.'));
    return;
  }
  const signal=busy(t('Готуємо відео…','Preparing video…'));
  const [width,height]=dimensions(aspect,1080);
  const info=width+' × '+height+t(' · 24 кадри/с',' · 24 fps');
  $('details').textContent=info;
  try{
    await document.fonts.ready;
    const result=lastExport||await encode({items,width,height,timeline:clock,labels:labels(),music:soundtrackOn(),volume:volume(),signal,
      progress:(p,format)=>{
        $('status').textContent=t('Експортуємо ','Exporting ')+format.toUpperCase()+' · '+Math.floor(p*100)+'%';
        $('progress').value=p;
      }
    });
    signal.throwIfAborted();
    if(android)lastExport=result;
    const {blob,ext}=result;
    url=URL.createObjectURL(blob);
    $('save').href=url;
    $('save').download='my2026moments-'+width+'x'+height+'.'+ext;
    $('save').hidden=false;
    offerSharing(blob,ext);
    if($('photosSave').hidden)offerPhoneSave(blob,ext);
    $('status').textContent=t('Відео готове','Your video is ready');
    $('details').textContent=ext.toUpperCase()+' · '+info+' · '+(blob.size/1e6).toFixed(1)+t(' МБ',' MB');
  }catch(e){
    if(signal.aborted)return finish();
    $('status').textContent=t('Експорт не завершено','Export failed');
    $('details').textContent=e.message;
  }
  abort=null;
  $('progress').hidden=true;
  $('cancel').textContent=t('Закрити','Close');
};
async function init(){
  rebuild();
  $('empty').disabled=false;
  welcome();
  try{
    const bytes=await (await fetch(trackUrl)).arrayBuffer();
    music=await new OfflineAudioContext(2,1,48000).decodeAudioData(bytes);
  }catch{
    // A native audio element can still play the track if Web Audio decoding is unavailable.
    music=null;
  }
  await document.fonts.ready;
  if(items.length)paint();
}
init();
