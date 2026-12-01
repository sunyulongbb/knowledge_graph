import sharp from 'sharp';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
export const imageExtensions = new Set(['jpg','jpeg','png','gif','webp','svg','bmp','ico','avif','heic','heif']);
export async function saveImageAsset(file: File, directory: string, prefix: string) {
  const format = file.name.split('.').pop()?.toLowerCase() || '';
  if (!imageExtensions.has(format)) throw new Error('不支持的图片格式');
  if (!file.size) throw new Error('图片内容为空，请重新复制图片或选择原文件上传');
  if (file.size > 20 * 1024 * 1024) throw new Error(`图片大小为 ${(file.size / 1024 / 1024).toFixed(1)}MB，超过 20MB 上限，请压缩后重试`);
  const bytes = Buffer.from(await file.arrayBuffer());
  const hash = createHash('sha256').update(bytes).digest('hex');
  await mkdir(directory, { recursive: true });
  const filename = `${hash}.${format}`;
  await writeFile(resolve(directory, filename), bytes, { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  const asset = { hash, name: file.name, format, size: bytes.length, originalUrl: `${prefix}/${filename}`, url: `${prefix}/${filename}`, previewUrl: '', thumbnailUrl: '', width: null as number | null, height: null as number | null, conversionStatus: 'failed', conversionError: '' };
  try {
    let pipeline = sharp(bytes, { limitInputPixels: 40_000_000 });
    if (format === 'heic' || format === 'heif') {
      const heif = require('libheif-js/wasm-bundle');
      const images = new heif.HeifDecoder().decode(bytes);
      try {
        const image = images[0];
        if (!image) throw new Error('HEIC 解码失败');
        const width = image.get_width(), height = image.get_height();
        if (width * height > 40_000_000) throw new Error('图片像素超过处理上限');
        const rgba = await new Promise<any>((resolve, reject) => image.display({ width, height, data: new Uint8ClampedArray(width * height * 4) }, (data: any) => data ? resolve(data) : reject(new Error('HEIC 解码失败'))));
        pipeline = sharp(Buffer.from(rgba.data), { raw: { width, height, channels: 4 } });
      } finally { images.forEach((image: any) => image.free()); }
    }
    const meta = await pipeline.metadata();
    asset.width = meta.autoOrient?.width || meta.width || null;
    asset.height = meta.autoOrient?.height || meta.height || null;
    await pipeline.clone().rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toFile(resolve(directory, `${hash}.preview.webp`));
    await pipeline.clone().rotate().resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toFile(resolve(directory, `${hash}.thumb.webp`));
    asset.previewUrl = `${prefix}/${hash}.preview.webp`;
    asset.thumbnailUrl = `${prefix}/${hash}.thumb.webp`;
    asset.url = asset.previewUrl;
    asset.conversionStatus = 'ready';
  } catch (error) { asset.conversionError = error instanceof Error ? error.message : String(error); }
  return asset;
}
