export const FPS = 24;
export function dimensions(aspect, short) {
  const [a,b] = aspect.split(':').map(Number);
  const unit = short/Math.min(a,b);
  return [Math.round(unit*a/2)*2, Math.round(unit*b/2)*2];
}

// Attack times measured on Plivka-track-trimmed.wav. Use frame coordinates throughout.
export const trackSeconds=16.038;
export const trackFrames=Math.round(trackSeconds*FPS);
const beats=[0,.400,.880,1.345,1.825,2.295,2.770,3.245,3.720,4.190,4.665,5.130,5.615,
  6.080,6.560,7.030,7.505,7.975,8.450,8.915,9.395,9.865,10.340,10.810,11.290,11.760,
  12.235,12.705,13.180,13.650,14.125,14.595,15.075,15.545,trackSeconds];

export const LAYERS=4;
const lastBeat=Math.round(beats.at(-2)*FPS);

// Spread rounding across the song instead of accumulating it at the last beat.
function beatCuts(count){
  const bars=beats.length-1;
  const cuts=[];
  if(count<=bars){
    for(let i=1;i<=count;i++)cuts.push(Math.round(beats[Math.round(i*bars/count)]*FPS));
  }else{
    for(let i=1;i<=bars;i++){
      const parts=Math.round(i*count/bars)-cuts.length;
      for(let k=1;k<=parts;k++){
        cuts.push(Math.round((beats[i-1]+(beats[i]-beats[i-1])*k/parts)*FPS));
      }
    }
  }
  return cuts;
}

export function timeline(items) {
  const n=items.length,frames=n?trackFrames:0;
  // Start the first transition on frame 1. Each previous layer keeps moving
  // until the renderer drops it, regardless of the length of its source.
  const starts=n>1?[0,1,...beatCuts(n-1).slice(0,-1)]:n?[0]:[];
  // On the final beat, shrink the remaining inset away for a clean last shot.
  const outro=n>1&&starts.at(-1)<lastBeat?lastBeat:frames;
  const ends=starts.map((_,i)=>starts[i+LAYERS]??(i<n-1&&outro<frames?frames-1:frames));
  const steps=starts.map((start,i)=>Math.min(4,Math.max(1,(starts[i+1]??outro)-start-1)/7));
  function at(frame){
    const t=Math.max(0,Math.min(frames-1,frame));
    const index=Math.max(0,starts.findLastIndex(x=>x<=t));
    const last=(starts[index+1]??frames)-1;
    const pose=t===last?7:Math.min(7,Math.floor((t-starts[index])/steps[index]+1e-9));
    const opening=index===0&&last>0?Math.max(0,1-t/Math.min(last,FPS)):0;
    const closing=t>=outro?(t-outro+1)/(frames-outro):0;
    const first=closing===1?index:Math.max(0,index+1-LAYERS);
    return {index,first,pose,opening,closing};
  }
  return {frames,starts,ends,at,jump:i=>!i||!n?0:items[i].video?starts[i]:
    Math.min((starts[i+1]??frames)-1,Math.ceil(starts[i]+steps[i]*7-1e-9))};
}

const clamp=(x,min,max)=>Math.max(min,Math.min(x,max));
const stops=[[.8,.18],[.22,.76],[.77,.71],[.22,.24],[.5,.83],[.82,.41],[.33,.16],[.17,.52],[.68,.81],[.61,.16]];
const wiggle=[0,-.021,.015,-.018,.012,-.009,.01,0];

function cover(ctx, image, w, h, zoom, focusX, focusY) {
  const scale = Math.max(w/image.width,h/image.height)*zoom;
  const width = image.width*scale, height = image.height*scale;
  ctx.drawImage(image,(w-width)*focusX,(h-height)*focusY,width,height);
}

// Filling a 20:9 screen with a 16:9 video crops 10% off each side.
// Keep another 2% clear on both sides of portrait captions.
const reelsInset=.12,captionGap=.07;
function captionLines(ctx,text,available){
  if(ctx.measureText(text).width<=available*1.15)return [text];
  // Balance two lines, preferring a space near the middle of the text.
  const characters=Array.from(text);
  let split=Math.ceil(characters.length/2);
  const middle=characters.length/2;
  let distance=middle*.45;
  characters.forEach((c,i)=>{
    if(c===' '&&Math.abs(i-middle)<distance){
      split=i;
      distance=Math.abs(i-middle);
    }
  });
  return [characters.slice(0,split).join('').trim(),characters.slice(split).join('').trim()].filter(Boolean);
}

export function draw(ctx, images, shot, labels) {
  const {width:w,height:h} = ctx.canvas;
  ctx.imageSmoothingQuality='high';
  function layer(i,pose,depth) {
    const f = pose/7;
    const [x,y] = stops[(i+stops.length-1)%stops.length];
    const zoom = i ? 2.6*Math.pow(1.12/2.6,f) : 1+(depth===0 ? .26*shot.opening : 0);
    const shift = (1-f)*.67;
    cover(ctx,images[i],w,h,zoom,.5+(x-.5)*shift+wiggle[pose],.5+(y-.5)*shift);
    if(!i || depth>=LAYERS-1 || i===shot.first) return;
    const exit=depth===0?shot.closing||0:0;
    const scale = Math.pow(.175,(pose+1)/8)*(1-exit*exit*(3-2*exit));
    const margin = scale/2+.03;
    const cx = clamp(.5+(x-.5)*f+wiggle[pose],margin,1-margin);
    const cy = clamp(.5+(y-.5)*f+wiggle[7-pose],margin,1-margin);
    ctx.save();
    ctx.translate(Math.round(w*(cx-scale/2)), Math.round(h*(cy-scale/2)));
    ctx.scale(scale,scale);
    ctx.beginPath();
    ctx.rect(0,0,w,h);
    ctx.clip();
    layer(i-1,7,depth+1);
    ctx.restore();
  }
  layer(shot.index,shot.pose,0);
  const fontSize=Math.min(w,h)*.044;
  const both=labels[0]&&labels[1];
  const portrait=h>w;
  const left=w*(portrait?reelsInset:.006);
  const right=w-left-(portrait?0:fontSize*.28);
  const available=both?(right-left-w*captionGap)/2:right-left;
  ctx.save();
  ctx.fillStyle='white';
  ctx.textBaseline='middle';
  ctx.shadowColor='rgba(0,0,0,.42)';
  ctx.shadowBlur=fontSize*.24;
  ctx.shadowOffsetY=fontSize*.04;
  labels.forEach((label,i)=>{
    if(!label)return;
    ctx.textAlign=i?'right':'left';
    ctx.font='400 '+fontSize+'px Manrope, sans-serif';
    const lines=captionLines(ctx,label,available);
    const widest=Math.max(...lines.map(line=>ctx.measureText(line).width),1);
    const size=fontSize*Math.min(1,available/widest);
    ctx.font='400 '+size+'px Manrope, sans-serif';
    lines.forEach((line,j)=>{
      // Align the ink, accounting for different side bearings of the outer glyphs.
      const metrics=ctx.measureText(line);
      const x=i?right-metrics.actualBoundingBoxRight:left+metrics.actualBoundingBoxLeft;
      const y=h*.5+(j-(lines.length-1)/2)*size*1.16;
      ctx.fillText(line,x,y,available);
    });
  });
  ctx.restore();
}
