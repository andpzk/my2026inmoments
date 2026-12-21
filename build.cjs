const fs = require('node:fs');
const esbuild = require('esbuild');
const dest = 'editor/assets/';
fs.copyFileSync('LICENSE',dest+'my2026inmoments-license.txt');
for (const set of ['latin', 'cyrillic']) {
  fs.copyFileSync('node_modules/@fontsource-variable/manrope/files/manrope-'+set+'-wght-normal.woff2', dest+set+'.woff2');
}
for (const lib of ['@fontsource-variable/manrope','mediabunny','@mediabunny/aac-encoder','lucide']) {
  fs.copyFileSync('node_modules/'+lib+'/LICENSE', dest+lib.split('/').pop()+'-license.txt');
}
const aac='node_modules/@mediabunny/aac-encoder/';
fs.writeFileSync(dest+'ffmpeg-license.txt',['README.md','licenses/ffmpeg/LICENSE.md','licenses/ffmpeg/COPYING.LGPLv2.1']
  .map(file=>fs.readFileSync(aac+file,'utf8')).join('\n\n'));
esbuild.buildSync({entryPoints:['src/main.js'],loader:{'.png':'dataurl','.wav':'dataurl'},bundle:true,format:'iife',minify:true,target:'es2022',outfile:dest+'app.js',sourcemap:false});

// An offline, single-file distribution. Keep the bundled license texts with it.
const read=file=>fs.readFileSync('editor/'+file,'utf8');
const embed=(file,type)=>'data:'+type+';base64,'+fs.readFileSync('editor/'+file).toString('base64');
const css=read('style.css').replace(/assets\/\w+\.woff2/g,file=>embed(file,'font/woff2'));
const js=read('assets/app.js').replace(/<\/script/gi,'<\\/script');
const notices=fs.readdirSync(dest).filter(f=>f.endsWith('-license.txt')).map(f=>f+'\n'+read('assets/'+f)).join('\n\n')
  .replace(/<\/script/gi,'<\\/script');
const html=read('index.html')
  .replace(/postcard-[1-3]\.webp/g,file=>embed(file,'image/webp'))
  .replaceAll('assets/mark.svg',embed('assets/mark.svg','image/svg+xml'))
  .replaceAll('href="icon.png"','href="'+embed('icon.png','image/png')+'"')
  .replace(/<link rel="stylesheet" href="style\.css(?:\?v=\d+)?">/,()=>'<style>'+css+'</style>')
  .replace(/<script defer src="assets\/app\.js(?:\?v=\d+)?"><\/script>/,'')
  .replace('</body>',()=>'<script type="text/plain" id="licenses">'+notices+'</script><script>'+js+'</script></body>');
fs.writeFileSync('my2026moments.html',html);
// Keep the previous local link usable.
fs.writeFileSync('Plivka.html',html);
