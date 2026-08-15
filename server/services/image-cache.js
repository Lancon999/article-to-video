import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {safeFetch} from './safe-fetch.js';

const extensions = {'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif', 'image/gif': '.gif'};
const rejectPattern = /(logo|icon|avatar|sprite|pixel|tracking|badge|emoji)/i;

export async function cacheArticleImages(images, {cacheDir, articleUrl, onProgress = () => {}}) {
  await fs.mkdir(cacheDir, {recursive: true});
  let completed = 0;
  const selected = images.slice(0, 12);
  const results = await Promise.all(selected.map(async (image) => {
    onProgress(completed, selected.length);
    let filenameFromUrl = '';
    try { filenameFromUrl = new URL(image.url).pathname.split('/').pop() || ''; } catch { return null; }
    if (!image?.url || rejectPattern.test(filenameFromUrl)) return null;
    try {
      const response = await safeFetch(image.url, {
        signal: AbortSignal.timeout(15000),
        headers: {'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36', accept: 'image/avif,image/webp,image/png,image/jpeg,image/*', ...(articleUrl ? {referer: articleUrl} : {})},
      });
      if (!response.ok) { console.warn(`[IMAGE DEBUG] download failed: HTTP ${response.status} ${image.url}`); return null; }
      const contentType = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
      const extension = extensions[contentType];
      const declaredSize = Number(response.headers.get('content-length') || 0);
      if (!extension || declaredSize > 15_000_000) { console.warn(`[IMAGE DEBUG] rejected content: ${contentType || 'unknown'} ${image.url}`); return null; }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length < 4_000 || buffer.length > 15_000_000) return null;
      const filename = `${crypto.createHash('sha256').update(image.url).digest('hex').slice(0, 24)}${extension}`;
      const localPath = path.join(cacheDir, filename);
      await fs.writeFile(localPath, buffer);
      const stats = await fs.stat(localPath);
      if (!stats.isFile() || stats.size < 4_000) throw new Error('Cached image is empty.');
      const imageUrl = `/media/images/${encodeURIComponent(filename)}`;
      console.log(`[IMAGE DEBUG] download success: ${filename} (${stats.size} bytes)`);
      return {...image, originalUrl: image.url, url: imageUrl, publicUrl: imageUrl, imageUrl, filename};
    } catch (error) {
      console.warn(`[image] Skipped ${image.url}: ${error.message}`);
      return null;
    } finally {
      completed += 1;
      onProgress(completed, selected.length);
    }
  }));
  const usable = results.filter(Boolean);
  console.log(`[IMAGE DEBUG] requested: ${selected.length} | usable images: ${usable.length} | download failed: ${selected.length - usable.length}`);
  return usable;
}

export async function cleanupDirectory(directory, maxAgeMs) {
  await fs.mkdir(directory, {recursive: true});
  const now = Date.now();
  for (const entry of await fs.readdir(directory, {withFileTypes: true})) {
    if (!entry.isFile()) continue;
    const target = path.join(directory, entry.name);
    try { if (now - (await fs.stat(target)).mtimeMs > maxAgeMs) await fs.unlink(target); } catch (error) { console.warn(`[cleanup] ${error.message}`); }
  }
}
