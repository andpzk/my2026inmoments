import {Input,ALL_FORMATS,BlobSource,CanvasSink} from 'mediabunny';
import {FPS} from './scene.js';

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
    signal.throwIfAborted();
    return {name:file.name,file,input,video,sink,start,duration,bitmap,trim:0,end:duration};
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
