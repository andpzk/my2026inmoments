import {createIcons,createElement,LockKeyhole,Download,ImagePlus,SkipBack,Play,Pause,SkipForward,Maximize,Minimize,Trash2,Plus,GripHorizontal,Ratio,Type,Music2,X,Volume2,ArrowRight} from 'lucide';
import {FPS,dimensions,timeline,draw} from './scene.js';
import {photo,soundtrack,encode} from './media.js';
import {clip,Frames,release,needsAudio,loadAudio} from './clips.js';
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
const ctx=$('preview').getContext('2d',{alpha:false});
let items=[],frame=0,aspect=document.querySelector('#aspect [aria-pressed=true]').textContent.trim(),music=null;
let clock=timeline([]),active=-1,playing=false,raf,context,voice,abort,url,noticeTimer;
let nativeTrack,previousSession,playId=0;
const schedule=()=>timeline(items);
const soundtrackOn=()=>$('musicOn').checked?music:null;
const labels=()=>[$('left').value.trim(),$('right').value.trim()];
const volume=()=>Number($('volume').value)/100;
const modal=()=>$('busy').open||$('confirm').open||$('welcome').open||$('browserTip').open;
function showBrowserTip(){
  if(!instagramAndroid||location.protocol!=='https:')return;
  // Only link to the editor. A blob URL and the current edit belong to this tab.
  const dialog=$('browserTip');
  $('openChrome').href='intent://'+location.host+location.pathname+'#Intent;scheme=https;package=com.android.chrome;end';
  $('stayHere').onclick=()=>dialog.close();
  dialog.showModal();
  // Keep the manual link available if Instagram blocks automatic app launches.
  // Mark the attempt first so returning to this tab cannot open Chrome again.
  const key='my2026inmoments:chromeAttempt';
  window.addEventListener('load',()=>{
    if(!dialog.open||document.hidden)return;
    try{
      if(sessionStorage.getItem(key))return;
      sessionStorage.setItem(key,'1');
      location.assign($('openChrome').href);
    }catch{
      // Without session storage, keep navigation manual to avoid a redirect loop.
    }
  },{once:true});
}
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
  $('levelLabel').hidden=!item.sound;
  $('silent').hidden=!!item.sound;
  $('silent').textContent=item.unreadable?t('Браузер не прочитав звукову доріжку.','Your browser could not read this audio track.'):t('Відео без звуку','This video has no audio.');
  $('level').value=item.level*100;
  fill($('level'));
}
for(const key of ['trim','end'])$(key).onchange=async()=>{
  const item=items[active],n=$(key).valueAsNumber;
  if(!item?.video)return;
  pause();
  const value=Math.min(n,item.duration);
  if(!Number.isFinite(value)||value<0||(key==='trim'?item.end-value:value-item.trim)<1/FPS){
    notify(t('Кінець фрагмента має бути пізніше за початок.','The clip must end after its start time.'));showClip();return;
  }
  const trim=key==='trim'?value:item.trim;
  if(needsAudio(item,trim,key==='end'?value:item.end)){
    const signal=busy(t('Готуємо звук фрагмента…','Preparing clip audio…'));
    try{await loadAudio(item,trim,signal)}
    catch{showClip();return}
    finally{finish()}
  }
  item[key]=value;
  decoder.clear();version++;
  frame=schedule().starts[active];
  settings();showClip();
};
$('level').oninput=()=>{
  pause();
  items[active].level=Number($('level').value)/100;
  fill($('level'));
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
  const hasClips=items.some(item=>item.sound&&item.level);
  const wantTrack=$('musicOn').checked;
  const useNative=wantTrack&&(!music||!window.AudioContext||(!playback&&appleMobile));
  if(useNative&&!hasClips)return startNative(offset);
  if(!context||context.state==='closed'){
    context=new AudioContext();
    context.onstatechange=()=>{
      if(context.state==='interrupted'&&playing)pause();
    };
  }
  // Start both the context and the sources inside the original tap handler.
  const resumed=context.resume();
  voice=soundtrack(context,items,clock,useNative?null:soundtrackOn(),offset,volume());
  if(useNative){
    const clips=voice;
    const started=startNative(offset);
    voice.stop=()=>{nativeTrack.pause();clips.stop()};
    return Promise.all([resumed,started]);
  }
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
  if($('musicOn').checked||items.some(item=>item.sound&&item.level)){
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
          notify(t('Не вдалося запустити звук. Натисніть ▶ ще раз або відкрийте сайт у Safari чи Chrome.','Audio could not start. Tap ▶ again or open the site in Chrome or Safari.'));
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
  fill($('volume'));
  if(voice?.gain)voice.gain.gain.value=volume();
  voice?.setVolume?.();
};

$('musicOn').onchange=()=>{
  const running=playing;
  pause();
  $('volume').disabled=!$('musicOn').checked;
  if(running)toggle();
};
$('left').oninput=$('right').oninput=paint;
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
  if($('phoneSave').disabled)return;
  if(abort){
    abort.abort();
    $('status').textContent=t('Скасовуємо…','Cancelling…');
  }else finish();
}
$('cancel').onclick=cancel;
$('busy').oncancel=e=>{e.preventDefault();cancel()};
$('busy').onclose=()=>{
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
function saveFeedback(message,saved=false){
  const hint=$('saveHint');
  hint.hidden=false;
  hint.classList.add('feedback');
  hint.classList.toggle('saved',saved);
  hint.textContent=message;
}
function offerPhoneSave(blob,ext){
  if(!android||typeof window.showSaveFilePicker!=='function')return;
  const button=$('phoneSave'),save=$('save'),share=$('photosSave');
  button.hidden=false;
  save.textContent=t('Завантажити файл','Download file');
  $('saveHint').textContent=t('Вибери папку «Відео» або інше місце на телефоні.',
    'Choose the Videos folder or another location on your phone.');
  button.onclick=async()=>{
    // The picker must open directly from the tap, before any asynchronous work.
    button.disabled=share.disabled=$('cancel').disabled=true;
    save.hidden=true;
    let handle,writer;
    try{
      handle=await window.showSaveFilePicker({
        suggestedName:save.download,
        startIn:'videos',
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
        saveFeedback(t('Збереження скасовано. Можна вибрати папку ще раз.',
          'Save cancelled. You can choose a folder again.'));
      }else{
        saveFeedback(t('Не вдалося зберегти відео. Вибери іншу папку або натисни «Завантажити файл».',
          'Could not save the video. Choose another folder or tap “Download file”.'));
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
  save.textContent=t('Спробувати ще раз','Try again');
  if(instagramAndroid){
    const preview=$('savedPreview');
    if(preview.hidden){
      preview.src=save.href;
      preview.hidden=false;
    }
    const alternative=$('photosSave').hidden
      ?t('Спробуй ⋮ → «Завантажити» в плеєрі нижче, якщо є така опція.','Try ⋮ → Download in the player below if available.')
      :t('Спробуй «Поділитися відео».','Try “Share video”.');
    saveFeedback(t('Запит надіслано. Перевір «Завантаження». Якщо файлу немає, Instagram міг заблокувати його. ',
      'Download requested. Check Downloads. If the file is missing, Instagram may have blocked it. ')+alternative+
      t(' У Chrome монтаж доведеться створити заново.',' Switching to Chrome requires starting over.'));
    return;
  }
  saveFeedback(t(`Запит надіслано. Шукай ${save.download} у завантаженнях браузера.`,
    `Download requested. Check your browser’s downloads for ${save.download}.`)+
    (appleMobile?t(' Відкрий його у «Файлах» → «Поділитися» → «Зберегти відео».',' Open it in Files → Share → Save Video.'):''));
}
function offerSharing(blob,ext){
  $('save').onclick=downloadRequested;
  if(appleMobile?ext!=='mp4':!android)return;
  const button=$('photosSave'),hint=$('saveHint');
  hint.hidden=false;
  hint.textContent=appleMobile
    ?t('Щоб додати ролик у «Фото», відкрий завантажений файл і вибери «Поділитися» → «Зберегти відео».','To add the video to Photos, open the downloaded file and choose Share → Save Video.')
    :t('Збережений ролик шукай у завантаженнях браузера.','Find the saved video in your browser’s downloads.');
  if(instagramAndroid){
    $('save').textContent=t('Завантажити файл','Download file');
    hint.textContent=t('Instagram може заблокувати завантаження. Перевір файл у «Завантаженнях», перш ніж закрити редактор.',
      'Instagram may block downloads. Check your Downloads folder before closing the editor.');
  }
  let files;
  try{
    files=[new File([blob],$('save').download,{type:'video/'+ext})];
    if(!navigator.share||!navigator.canShare?.({files}))return;
  }catch{return}
  $('save').textContent=t('Завантажити файл','Download file');
  if(!appleMobile)button.textContent=t('Поділитися відео','Share video');
  button.hidden=button.disabled=false;
  const instruction=instagramAndroid
    ?t('Натисни «Поділитися відео» й вибери застосунок. Instagram може блокувати завантаження файлів.',
      'Tap “Share video” and choose an app. Instagram may block file downloads.')
    :appleMobile
    ?t('У меню «Поділитися» вибери «Зберегти відео».','Choose Save Video in the share menu.')
    :t('Вибери застосунок у меню «Поділитися» або завантаж файл.','Choose an app in the share menu or download the file.');
  hint.textContent=instruction;
  // iOS requires a fresh tap after encoding. Share only the video file.
  button.onclick=async function shareVideo(){
    button.disabled=true;
    hint.classList.remove('saved');
    hint.textContent=instruction;
    try{
      await navigator.share({files});
      if(android&&button.onclick===shareVideo)saveFeedback(t('Перевір відео у вибраному застосунку.','Check the video in the app you selected.'));
    }catch(error){
      if(button.onclick!==shareVideo)return;
      if(error.name==='AbortError'){
        if(android)saveFeedback(t('Передавання скасовано. Можна спробувати ще раз.','Sharing cancelled. You can try again.'));
      }else{
        hint.textContent=appleMobile
          ?t('Не вдалося відкрити меню. Завантаж файл і відкрий його у «Файлах» → «Поділитися» → «Зберегти відео».','Could not open the share menu. Download the video, open it in Files and choose Share → Save Video.')
          :t('Не вдалося відкрити меню. Завантаж відео як файл.','Could not open the share menu. Download the video as a file.');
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
      if(item.unreadable)messages.push(t('Звук відео не підтримується браузером.','Your browser does not support the audio in this video.'));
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
    notify(t('Браузер не може додати музику до файлу. Відкрийте сайт у Safari чи Chrome або вимкніть музику.','Your browser cannot add music to the video. Open the site in Chrome or Safari, or turn off music.'));
    return;
  }
  const signal=busy(t('Готуємо відео…','Preparing video…'));
  const [width,height]=dimensions(aspect,1080);
  const info=width+' × '+height+t(' · 24 кадри/с',' · 24 fps');
  $('details').textContent=info;
  try{
    await document.fonts.ready;
    const {blob,ext}=await encode({items,width,height,timeline:clock,labels:labels(),music:soundtrackOn(),volume:volume(),signal,
      progress:(p,format)=>{
        $('status').textContent=t('Експортуємо ','Exporting ')+format.toUpperCase()+' · '+Math.floor(p*100)+'%';
        $('progress').value=p;
      }
    });
    signal.throwIfAborted();
    url=URL.createObjectURL(blob);
    $('save').href=url;
    $('save').download='my2026moments-'+width+'x'+height+'.'+ext;
    $('save').hidden=false;
    offerSharing(blob,ext);
    offerPhoneSave(blob,ext);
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
  showBrowserTip();
  rebuild();
  $('empty').disabled=false;
  if($('browserTip').open)$('browserTip').onclose=welcome;
  else welcome();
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
