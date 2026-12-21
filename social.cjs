// Render the share card once, using the project's existing photo grid and font.
// Run with node social.cjs after npm ci. No browser is needed on GitHub Pages.
const {chromium}=require('playwright-core');
const fs=require('node:fs');
const path=require('node:path');
const data=(file,type)=>'data:'+type+';base64,'+fs.readFileSync(path.join(__dirname,file)).toString('base64');
const font=data('node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2','font/woff2');
const grid=data('src/demo.png','image/png');
const mark=data('editor/assets/mark.svg','image/svg+xml');
const html=`<!doctype html><style>
@font-face{font-family:Manrope;src:url(${font});font-weight:200 800}
*{box-sizing:border-box}
body{margin:0;overflow:hidden;text-align:center;color:white;background:radial-gradient(ellipse at 50% 5%,#6588ff 0%,#3556ed 51%,#1932bb 100%);height:630px}
.photo{position:absolute;background:#fffdf8;padding:8px 8px 18px;border-radius:9px;
  box-shadow:0 3px 6px #0a143042,0 14px 26px #09194163}
.photo div{width:100%;height:100%;border-radius:3px;background-image:url(${grid})}
.title{position:absolute;width:100%;top:296px;font:800 124px/1.12 Manrope;letter-spacing:-7px;word-spacing:8px}
.sub{position:absolute;top:437px;width:100%;font:italic 107px/1 'Times New Roman',serif;letter-spacing:-4px}
.pen{position:absolute;left:0;top:0;color:#ffe387}
</style>
${[
// Photo index, centre, size and rotation. The central square also works as a thumbnail.
[5,8,311,222,-24],[2,1192,311,222,24],
[3,195,233,224,-17],[6,1005,233,224,17],
[0,390,179,231,-10],[8,810,179,231,10],
[4,600,153,251,0]
].map(([id,x,y,w,angle])=>{
  const h=w+10,scale=(h-26)/338;
  const offsetX=(id%3*512+256)*scale-(w-16)/2;
  const offsetY=(Math.floor(id/3)*341.33+1.5)*scale;
  return `<div class="photo" style="width:${w}px;height:${h}px;left:${x-w/2}px;top:${y-h/2}px;transform:rotate(${angle}deg)"><div style="background-size:${1536*scale}px auto;background-position:-${offsetX}px -${offsetY}px"></div></div>`;
}).join('')}
<div class="title">my 2026</div>
<div class="sub">in moments</div>
<svg class="pen" width="1200" height="630" viewBox="0 0 1200 630" fill="none" stroke="currentColor" stroke-linecap="round">
  <path d="M463 558 Q641 526 842 548 Q710 546 595 568" stroke-width="7"/>
  <path d="M340 366l-27 -14 M332 385l-36 1 M338 405l-25 13 M860 366l27 -14 M868 385l36 1 M862 405l25 13" stroke-width="8"/>
</svg>`;
async function render(){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:630}});
    await page.setContent(html);
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:'editor/moments-cover.jpg',quality:93});
    await page.setViewportSize({width:192,height:192});
    await page.setContent(`<!doctype html><body style="margin:0;display:grid;place-items:center;height:100vh;background:white"><img src="${mark}" width="180" height="180">`);
    await page.screenshot({path:'editor/icon.png'});
  }finally{await browser.close()}
}
render().catch(error=>{console.error(error);process.exitCode=1});
