import assert from 'node:assert/strict';
import {timeline,trackFrames,FPS,dimensions,draw} from '../src/scene.js';

// Both output formats must cover the canvas at preview and export sizes.
for(const short of [720,1080])for(const aspect of ['9:16','1:1']){
  const [width,height]=dimensions(aspect,short);
  assert.deepEqual([width,height],[short,aspect==='9:16'?short*16/9:short]);
  const portrait={width:3024,height:4032};
  const noop=()=>{};
  const ctx={canvas:{width,height},save:noop,restore:noop,translate:noop,scale:noop,
    beginPath:noop,rect:noop,clip:noop,drawImage:(_,x,y,w,h)=>{
      assert(x<=0&&y<=0&&x+w>=width&&y+h>=height);
    }};
  draw(ctx,[portrait,portrait],{index:1,pose:7,opening:0},[]);
}

assert.equal(trackFrames,385);
const beatFrames=timeline(Array(33).fill({})).starts;
assert.deepEqual(beatFrames.slice(0,4),[0,21,32,44]);
assert.equal(beatFrames.at(-1),373);
for(let count=1;count<=200;count++){
  const items=Array(count).fill({});
  const t=timeline(items);
  if(count>1){
    const cut=Math.round(.880*FPS);
    for(let frame=0;frame<cut;frame++){
      assert.deepEqual(t.at(frame),{index:0,first:0,pose:7,opening:0,closing:0});
    }
    assert.equal(t.at(cut).index,1);
    if(count<=12)assert((t.starts[2]??t.frames)-cut>=FPS);
  }else assert(t.at(0).opening>t.at(1).opening);
  assert.equal(t.frames,trackFrames);

  t.starts.forEach((frame,index)=>{
    assert.equal(t.at(frame).index,index);
    assert.equal(t.at(t.jump(index)).index,index);
    assert.equal(t.at((t.starts[index+1]??t.frames)-1).pose,7);
    if(count<=33)assert(beatFrames.includes(frame));
  });
  if(count>33)assert(beatFrames.every(frame=>t.starts.includes(frame)));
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
