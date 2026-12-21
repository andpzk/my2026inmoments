import {AudioBufferSource, Output, CanvasSource, BufferTarget, Mp4OutputFormat, WebMOutputFormat, canEncodeVideo, canEncodeAudio} from 'mediabunny';
import {draw,FPS,LAYERS} from './scene.js';
import {t} from './language.js';
import {Frames} from './clips.js';

export async function photo(file,longSide){
  const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
  const k=longSide/Math.max(bitmap.width,bitmap.height);
  if (k>=1) return bitmap;
  try {
    return await createImageBitmap(bitmap,{resizeWidth:Math.max(1,Math.round(k*bitmap.width)),
      resizeHeight:Math.max(1,Math.round(k*bitmap.height)),resizeQuality:'high'});
  }finally{bitmap.close()}
}

export function soundtrack(context,timeline,music,offset,volume){
  const duration=timeline.frames/FPS,t=context.currentTime;
  const player=context.createBufferSource();
  const fade=context.createGain(), gain=context.createGain();
  player.buffer=music;
  const attack=Math.min(.005,duration/4), end=duration-Math.min(.075,duration/3);
  fade.gain.setValueAtTime(Math.min(1,offset/attack,(duration-offset)/(duration-end)),t);
  if(offset<attack) fade.gain.linearRampToValueAtTime(1,t+attack-offset);
  if(offset<end) fade.gain.setValueAtTime(1,t+end-offset);
  fade.gain.linearRampToValueAtTime(0,t+duration-offset);
  gain.gain.value=volume;
  player.connect(fade).connect(gain).connect(context.destination);
  player.start(t,offset,duration-offset);
  return {gain,stop(){player.stop();gain.disconnect()}};
}

async function formats(width,height,music) {
  const pairs=[];
  const bitrate=Math.round(width*height*5);
  for(const [video,audio,format] of [['avc','aac','mp4'],['vp9','opus','webm'],['vp8','opus','webm']]){
    if(!await canEncodeVideo(video,{width,height,bitrate,frameRate:FPS}))continue;
    let sound=audio;
    if(music && !await canEncodeAudio(audio,{numberOfChannels:2,sampleRate:48000,bitrate:192000})){
      if(video!=='avc'|| !await canEncodeAudio('opus',{numberOfChannels:2,sampleRate:48000}))continue;
      sound='opus';
    }
    pairs.push({video,audio:sound,format,bitrate});
  }
  return pairs;
}

async function render(options,codec,mix){
  const {items,width,height,timeline,labels,progress,signal}=options;
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const ctx=canvas.getContext('2d',{alpha:false});
  const target=new BufferTarget();
  const format=codec.format==='mp4'?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat();
  const out=new Output({target,format});
  const video=new CanvasSource(canvas,{codec:codec.video,bitrate:codec.bitrate,keyFrameInterval:2,latencyMode:'quality'});
  out.addVideoTrack(video,{frameRate:FPS});
  const audio=mix&&new AudioBufferSource({codec:codec.audio,bitrate:192000});
  if(audio)out.addAudioTrack(audio);
  const images=[];
  const decoder=new Frames(false);
  try{
    await out.start();
    if(audio)await audio.add(mix);
    let last={};
    for(let frame=0;frame<timeline.frames;frame++){
      signal.throwIfAborted();
      const shot=timeline.at(frame);
      const i=shot.index;
      if(i!==last.index){
        const expired=i-LAYERS;
        if(expired>=0){
          if(items[expired].file&&!items[expired].video)images[expired].close();
          images[expired]=null;
        }
        images[i]=items[i].file&&!items[i].video?await photo(items[i].file,Math.max(width,height)*1.25):items[i].bitmap;
      }
      const moving=items.slice(shot.first,i+1).some(item=>item.video);
      if(moving||decoder.state.size)await decoder.update(items,images,timeline,shot,frame);
      if(moving||shot.pose!==last.pose||shot.closing!==last.closing||shot.opening!==last.opening||i!==last.index) draw(ctx,images,shot,labels);
      last=shot;
      await video.add(frame/FPS,1/FPS);
      if(frame%4===0){
        progress(frame/timeline.frames,codec.format);
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    signal.throwIfAborted();
    await out.finalize();
    return {blob:new Blob([target.buffer],{type:format.mimeType}),ext:codec.format};
  }catch(error){
    if(out.state==='started')await out.cancel().catch(()=>{});
    throw error;
  }finally{
    decoder.clear();
    images.forEach((b,i)=>{if(items[i].file&&!items[i].video)b?.close()});
    canvas.width=canvas.height=0;
  }
}

export async function encode(options){
  const {music,width,height,volume,signal,timeline}=options;
  const candidates=await formats(width,height,music);
  if(!candidates.length)throw Error(t('Цей браузер не підтримує експорт у 1080p. Спробуйте актуальний Chrome або Edge.','This browser cannot export at 1080p. Try the latest version of Chrome or Edge.'));
  let mix=null;
  if(music){
    const context=new OfflineAudioContext(2,timeline.frames*(48000/FPS),48000);
    soundtrack(context,timeline,music,0,volume);
    mix=await context.startRendering();
  }
  for(const codec of candidates){
    signal.throwIfAborted();
    try{return await render(options,codec,mix)}
    catch(error){
      signal.throwIfAborted();
      console.warn('Encoding failed',codec.video,error);
    }
  }
  throw Error(t('Не вдалося закодувати відео в 1080p. Закрийте зайві вкладки й повторіть спробу.','Could not encode the video at 1080p. Close other tabs and try again.'));
}
