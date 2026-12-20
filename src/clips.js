import {Input,ALL_FORMATS,BlobSource,CanvasSink,AudioBufferSink} from 'mediabunny';
import {FPS,trackFrames} from './scene.js';

async function decodeSound(track,start,duration,signal){
  if(!track||!await track.canDecode())return null;
  let sound=null;
  for await(const {buffer,timestamp} of new AudioBufferSink(track).buffers(start,start+duration)){
    signal.throwIfAborted();
    sound??=new AudioBuffer({sampleRate:buffer.sampleRate,length:Math.ceil(duration*buffer.sampleRate),
      numberOfChannels:Math.min(buffer.numberOfChannels,2)});
    const offset=Math.round((timestamp-start)*sound.sampleRate);
    if(offset+buffer.length<=0||offset>=sound.length)continue;
    for(let c=0;c<sound.numberOfChannels;c++){
      sound.copyToChannel(buffer.getChannelData(c).subarray(Math.max(0,-offset)),c,Math.max(offset,0));
    }
  }
  return sound;
}
// Never buffer more source audio than one montage, even for long phone videos.
const windowSeconds=trackFrames/FPS;
export function needsAudio(item,trim,end){
  return item.track && (trim<item.soundStart || Math.min(end,trim+windowSeconds)>item.soundEnd);
}
export async function loadAudio(item,trim,signal){
  const soundEnd=Math.min(item.duration,trim+windowSeconds);
  let sound=null;
  try{sound=await decodeSound(item.track,item.start+trim,soundEnd-trim,signal)}
  catch{signal.throwIfAborted()}
  signal.throwIfAborted();
  Object.assign(item,{sound,soundStart:trim,soundEnd,unreadable:!!item.track&&!sound});
}
export async function clip(file,signal){
  const input=new Input({formats:ALL_FORMATS,source:new BlobSource(file)});
  let bitmap;
  try{
    const video=await input.getPrimaryVideoTrack();
    if(!video||!await video.canDecode())throw Error('codec');
    const start=await video.getFirstTimestamp();
    const duration=(await video.computeDuration())-start;
    if(!(duration>0&&isFinite(duration)))throw Error('duration');
    const width=await video.getDisplayWidth(),height=await video.getDisplayHeight();
    const previewWidth=Math.max(1,Math.round(width*Math.min(1,1152/Math.max(width,height))));
    const sink=new CanvasSink(video,{width:previewWidth});
    const first=await sink.getCanvas(start+.00001);
    bitmap=await createImageBitmap(first.canvas);
    const track=await input.getPrimaryAudioTrack();
    const item={name:file.name,file,input,video,sink,start,duration,bitmap,trim:0,end:duration,track,level:1};
    await loadAudio(item,0,signal);
    return item;
  }catch(e){bitmap?.close();input.dispose();throw e}
}
export function release(item){
  item.bitmap.close();
  item.input?.dispose();
}

// Both paths decode video at the same ordered timestamps. Only keep the visible layers.
export class Frames{
  constructor(preview){this.preview=preview;this.state=new Map()}
  forget(item){
    const s=this.state.get(item);
    if(s)s.iter.return().catch(()=>{});
    this.state.delete(item);
  }
  clear(){for(const item of this.state.keys())this.forget(item)}
  async read(item,frame,visibleFrames){
    const length=item.end-item.trim;
    // Use source seconds for every wrap, including trims between output frames.
    const cycle=Math.floor((frame/FPS+1e-8)/length);
    let s=this.state.get(item);
    if(!s||cycle!==s.cycle||frame<s.pos||frame>s.pos+8){
      this.forget(item);
      const sink=this.preview?item.sink:new CanvasSink(item.video,{poolSize:4});
      function* times(){
        for(let i=frame;i<visibleFrames;i++){
          const local=i/FPS-cycle*length;
          if(local>=length-1e-8)break;
          yield item.start+item.trim+Math.max(0,local)+1e-8;
        }
      }
      s={iter:sink.canvasesAtTimestamps(times()),cycle,pos:frame-1,canvas:item.bitmap};
      this.state.set(item,s);
    }
    while(s.pos<frame){
      const {value}=await s.iter.next();
      if(value)s.canvas=value.canvas;
      s.pos++;
    }
    return s.canvas;
  }
  async update(items,images,timeline,{first,index},frame){
    const shown=items.slice(first,index+1);
    for(const item of this.state.keys())if(!shown.includes(item))this.forget(item);
    await Promise.all(shown.map(async(item,offset)=>{
      if(!item.video)return;
      const i=first+offset,start=timeline.starts[i];
      images[i]=await this.read(item,frame-start,timeline.ends[i]-start);
    }));
  }
}
