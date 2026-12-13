import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';

const desktop = resolve('apps/desktop');
const from = JSON.parse(await readFile(join(desktop,'package.json'),'utf8'));
const destination = resolve('.local/ow-review');
await mkdir(destination,{recursive:true});
const target = await mkdtemp(join(destination,'ow-'+from.version+'-'));
const manifest = {
  name:'tftgg-review', productName:'TFTGG Review', version:from.version,
  author:from.author, private:true, type:'module', main:'electron/main.cjs',
  scripts:{start:'ow-electron . --review'},
  dependencies:from.dependencies,
  devDependencies:{
    '@overwolf/ow-electron':'44.11.3',
    '@overwolf/ow-electron-builder':'26.18.2',
    '@overwolf/ow-electron-packages-types':'1.1.15'
  },
  overwolf:{packages:['gep']}
};
await mkdir(join(target,'electron'));
const files = (await readdir(join(desktop,'electron'))).filter(name=>/\.(cjs|mjs)$/.test(name));
files.push('starter-guide.json');
for (const file of files) await cp(join(desktop,'electron',file),join(target,'electron',file));
await cp(join(desktop,'dist'),join(target,'dist'),{
  recursive:true,
  filter:path=>!/(?:^|[\\/])\.|\.(?:map|pem|key|log)$/i.test(path)
});
await writeFile(join(target,'package.json'),JSON.stringify(manifest,null,2)+'\n');
const index = await readFile(join(target,'dist/index.html'));
const main = await readFile(join(target,manifest.main),'utf8');
if (!main.includes('createReviewSession') || !index.includes('assets/')) throw Error('Review entry missing');
console.log('Local OW development project:',target);
console.log('Renderer index SHA-256:',createHash('sha256').update(index).digest('hex'));
