import { test, expect } from 'bun:test';
import sharp from 'sharp';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveImageAsset } from '../src/server/image-assets.ts';
test('preserves originals, creates WebP derivatives and deduplicates by SHA-256', async () => {
  const dir=await mkdtemp(join(tmpdir(),'kg-images-'));
  try {
    const bytes=await sharp({create:{width:80,height:40,channels:3,background:'red'}}).png().toBuffer();
    const a=await saveImageAsset(new File([bytes],'one.png'),dir,'/images');
    const b=await saveImageAsset(new File([bytes],'two.png'),dir,'/images');
    expect(a.hash).toBe(b.hash);expect(a.width).toBe(80);expect(a.height).toBe(40);expect(a.conversionStatus).toBe('ready');
    expect(await readFile(join(dir,`${a.hash}.png`))).toEqual(bytes);
    expect((await sharp(join(dir,`${a.hash}.thumb.webp`)).metadata()).format).toBe('webp');
  } finally {await rm(dir,{recursive:true,force:true});}
});
test('failed HEIC decoding still preserves original',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'kg-images-'));
  try{const a=await saveImageAsset(new File(['invalid heic'],'bad.heic'),dir,'/images');expect(a.conversionStatus).toBe('failed');expect(await readFile(join(dir,`${a.hash}.heic`),'utf8')).toBe('invalid heic');}finally{await rm(dir,{recursive:true,force:true});}
});
test('real HEIC and HEIF decode under Bun and encode WebP',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'kg-heic-'));
  try {
    const bytes=await Bun.file(new URL('./fixtures/example.heic',import.meta.url)).arrayBuffer();
    for(const name of ['example.heic','example.heif']) {
      const a=await saveImageAsset(new File([bytes],name),dir,'/images');
      expect(a.conversionError).toBe('');expect(a.conversionStatus).toBe('ready');expect(a.width).toBeGreaterThan(0);
    }
  }finally{await rm(dir,{recursive:true,force:true});}
});
