import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = resolve('apps/desktop');
const trial = process.argv.includes('--trial');
const { version } = JSON.parse(readFileSync(resolve(root,'package.json')));
const result = await build({
  root, configFile:false, publicDir:false, plugins:[react()], logLevel:'error',
  define:{'process.env.NODE_ENV':'"production"'},
  build:{write:false,lib:{entry:resolve(root,trial?'src/trial-entry.tsx':'src/review-entry.tsx'),name:'TFTGGReview',formats:['iife']}}
});
const files = [result].flat().flatMap(bundle => bundle.output);
const images = new Map();
function inline(path) {
  if (images.has(path)) return images.get(path);
  const type = path.endsWith('woff2') ? 'font/woff2' : 'image/png';
  return 'data:' + type + ';base64,' + readFileSync(resolve(root,'public',path.slice(1))).toString('base64');
}
const styles = files.find(f=>f.fileName.endsWith('.css')).source;
const script = files.find(f=>f.type==='chunk').code;
const art = /(?<=["'`])\/tft-art\/[\d.]+\/tft-(champion|item)\/[^"'`]+\.png/g;
// Keep the single-file trial small enough to send in chat, using the existing Chromium installation.
if (trial) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const path of new Set([...(script.match(art) ?? []), '/arena/prismatic-stage.png'])) {
      const png = inline(path);
      const webp = await page.evaluate(async source=>{
        const image = new Image();
        image.src = source;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext('2d').drawImage(image,0,0);
        return canvas.toDataURL('image/webp',0.9);
      },png);
      if (webp.startsWith('data:image/webp;') && webp.length < png.length) images.set(path,webp);
    }
  } finally {
    await browser.close();
  }
}
// Keep the large embedded arena out of a custom-property substitution (CSS length limit).
const css = styles
  .replace(/(url\([^)]*prismatic-stage\.png[^)]*\)[^;]*?),\s*var\(--bg\)/g, '$1,#111522')
  .replace(/\/(?:fonts|arena)\/[\w.-]+/g,inline);
const js = script
  .replace(art,inline)
  .replace(/<\/script/gi,'<\\/script');
const revision = trial ? version+'-'+createHash('sha256').update(script).update(styles).digest('hex').slice(0,8) : version;
const title = trial ? 'AI 덱 추천 · 라운드 공략' : '모의 경기로 덱 찾기';
const license = readFileSync(resolve(root,'public/fonts/OFL.txt'),'utf8').replaceAll('<','&lt;');
const page = `<!doctype html><html lang="ko"${trial?` data-build="${revision}"`:''}><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
  + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; font-src data:; connect-src \'none\'">'
  + '<title>TFTGG · '+title+'</title><style>'+css+'</style><div id="root"></div>'
  + `<pre hidden id="font-license">${license}</pre><script>${js}</script></html>`;
if (/RGAPI-|BEGIN PRIVATE KEY/.test(page)) throw Error('Unexpected private material');
const destination = resolve('dist-windows',version);
mkdirSync(destination,{recursive:true});
const filename = resolve(destination,`TFTGG-${trial?'Trial':'Review'}-${revision}.html`);
writeFileSync(filename,page);
console.log(filename,Buffer.byteLength(page));
