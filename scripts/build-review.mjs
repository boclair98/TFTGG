import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
const root = resolve('apps/desktop');
const { version } = JSON.parse(readFileSync(resolve(root,'package.json')));
const result = await build({
  root, configFile:false, publicDir:false, plugins:[react()], logLevel:'error',
  define:{'process.env.NODE_ENV':'"production"'},
  build:{write:false,lib:{entry:resolve(root,'src/review-entry.tsx'),name:'TFTGGReview',formats:['iife']}}
});
const files = [result].flat().flatMap(bundle => bundle.output);
function inline(path) {
  const type = path.endsWith('woff2') ? 'font/woff2' : 'image/png';
  return 'data:' + type + ';base64,' + readFileSync(resolve(root,'public',path.slice(1))).toString('base64');
}
// Keep the large embedded arena out of a custom-property substitution (CSS length limit).
const css = files.find(f=>f.fileName.endsWith('.css')).source
  .replace(/(url\([^)]*prismatic-stage\.png[^)]*\)[^;]*?),\s*var\(--bg\)/g, '$1,#111522')
  .replace(/\/(?:fonts|arena)\/[\w.-]+/g,inline);
const js = files.find(f=>f.type==='chunk').code
  .replace(/(?<=["'`])\/tft-art\/[\d.]+\/tft-(champion|item)\/[^"'`]+\.png/g,inline)
  .replace(/<\/script/gi,'<\\/script');
const page = '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; font-src data:; connect-src \'none\'">'
  + '<title>TFTGG · 모의 경기로 덱 찾기</title><style>'+css+'</style><div id="root"></div><script>'+js+'</script></html>';
if (/RGAPI-|BEGIN PRIVATE KEY/.test(page)) throw Error('Unexpected private material');
const destination = resolve('dist-windows',version);
mkdirSync(destination,{recursive:true});
const filename = resolve(destination,'TFTGG-Review-'+version+'.html');
writeFileSync(filename,page);
console.log(filename,Buffer.byteLength(page));
