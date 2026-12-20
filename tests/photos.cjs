const fs=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');

// Supply actual files through the editor's picker, including in the mobile tests.
function photos(count){
  return Array.from({length:count},(_,i)=>({
    name:'shot-'+i+'.webp',mimeType:'image/webp',
    buffer:fs.readFileSync(join(__dirname,'../editor/postcard-'+(i%3+1)+'.webp'))
  }));
}
async function uploadPhotos(page,count=3){
  assert.equal(await page.locator('.tile').count(),0);
  assert(await page.isDisabled('#export'));
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.click('#empty')]);
  await picker.setFiles(photos(count));
  await page.waitForSelector('.tile.active');
  assert.equal(await page.locator('.tile').count(),count);
  assert(await page.isEnabled('#export'));
}
module.exports={photos,uploadPhotos};
