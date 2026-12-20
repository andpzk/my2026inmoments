import assert from 'node:assert/strict';
import {timeline,trackFrames,FPS,dimensions,draw} from '../src/scene.js';

// Matching portrait inputs should settle with all four edges in the frame.
for(const short of [720,1080]){
  const [width,height]=dimensions('3:4',short);
  const portrait={width:3024,height:4032};
  const bounds=[];
  const noop=()=>{};
  const ctx={canvas:{width,height},save:noop,restore:noop,translate:noop,scale:noop,
    beginPath:noop,rect:noop,clip:noop,drawImage:(_,x,y,w,h)=>bounds.push([x,y,w,h])};
  draw(ctx,[portrait,portrait],{index:1,pose:7,opening:0},[]);
  for(const [x,y,w,h] of bounds)assert(Math.abs(x)+Math.abs(y)+Math.abs(w-width)+Math.abs(h-height)<1e-6);
}

assert.equal(trackFrames,385);
const beatFrames=timeline(Array(35).fill({})).starts;
assert.deepEqual(beatFrames.slice(0,4),[0,1,10,21]);
assert.equal(beatFrames.at(-1),373);
for(let count=1;count<=200;count++){
  const items=Array(count).fill({});
  const t=timeline(items);
  if(count>1)assert.equal(t.at(1).index,1);
  else assert(t.at(0).opening>t.at(1).opening);
  assert.equal(t.frames,trackFrames);

  t.starts.forEach((frame,index)=>{
    assert.equal(t.at(frame).index,index);
    assert.equal(t.at(t.jump(index)).index,index);
    assert.equal(t.at((t.starts[index+1]??t.frames)-1).pose,7);
    if(count<=35)assert(beatFrames.includes(frame));
  });
  if(count>35)assert(beatFrames.every(frame=>t.starts.includes(frame)));
}
assert.equal(timeline([]).frames,0);
for(let n=1;n<=12;n++){
  const photos=timeline(Array(n).fill({}));
  const clips=Array.from({length:n},(_,i)=>({video:true,trim:.5,end:i%2?120:1}));
  for(const items of [clips,clips.map((v,i)=>i%2?v:{})]){
    const t=timeline(items);
    assert.equal(t.frames,trackFrames);
    assert.deepEqual(t.starts,photos.starts);
    const transitions=new Set();
    for(let frame=0;frame<t.frames;frame++){
      const shot=t.at(frame);
      assert.equal(shot.first,t.ends.findIndex(end=>end>frame));
      if(shot.index)transitions.add(shot.index);
      if(shot.closing)transitions.add('outro');
    }
    if(n===12)assert.equal(transitions.size,12);
    t.starts.forEach((start,i)=>{
      assert.equal(t.ends[i],t.starts[i+4]??(i<n-1?trackFrames-1:trackFrames));
      assert(t.ends[i]>start);
      if(items[i].video)assert.equal(t.jump(i),start);
    });
  }
}
console.log('Timing OK');
