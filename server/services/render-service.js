import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import {bundle} from '@remotion/bundler';
import {renderMedia, selectComposition} from '@remotion/renderer';

const slugify = (value) => String(value || 'article-video').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 70).toLowerCase() || 'article-video';

const jobs = new Map();
let bundlePromise;
const queue = [];
let rendering = false;

async function processQueue() {
  if (rendering || !queue.length) return;
  rendering = true;
  const {job, input} = queue.shift();
  await run(job, input);
  rendering = false;
  void processQueue();
}

export function getRenderJob(id) {
  return jobs.get(id) || null;
}

export function startRenderJob({article, scenes, audioSettings, subtitleSettings, videoConfig, root}) {
  const id = crypto.randomUUID();
  const job = {id, status: 'queued', progress: 0, stage: 'Preparing video…', createdAt: Date.now()};
  jobs.set(id, job);
  queue.push({job, input: {article, scenes, audioSettings, subtitleSettings, videoConfig, root}});
  void processQueue();
  return job;
}

async function run(job, {article, scenes, audioSettings, subtitleSettings, videoConfig, root}) {
  let outputLocation;
  try {
    job.status = 'rendering';
    job.progress = 2;
    bundlePromise ||= bundle({entryPoint: path.join(root, 'src/remotion/index.jsx'), webpackOverride: (config) => config});
    const serveUrl = await bundlePromise;
    job.stage = 'Loading composition…';
    job.progress = 8;
    const inputProps = {article, scenes, audioSettings, subtitleSettings, videoConfig};
    const browserExecutable = process.env.CHROMIUM_PATH || undefined;
    const composition = await selectComposition({serveUrl, id: 'ArticleShort', inputProps, browserExecutable});
    const outputDir = path.join(root, 'output');
    await fs.mkdir(outputDir, {recursive: true});
    const filename = `${slugify(article.title)}-${new Date().toISOString().slice(0, 10)}-${Date.now()}.mp4`;
    outputLocation = path.resolve(outputDir, filename);
    console.log(`[RENDER] composition=ArticleShort | scenes=${scenes.length} | output=${outputLocation}`);
    scenes.forEach((scene, index) => {
      const image = String(scene.imageUrl || scene.image || 'none').slice(0, 180);
      const audio = String(scene.audio || 'none');
      console.log(`[RENDER SCENE ${String(index + 1).padStart(2, '0')}] image=${image} | audio=${audio.startsWith('data:') ? 'inline-audio' : audio.slice(0, 180)}`);
    });
    job.stage = 'Rendering frames…';
    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      crf: videoConfig?.quality === 'high' ? 16 : videoConfig?.quality === 'fast' ? 23 : 19,
      outputLocation,
      inputProps,
      browserExecutable,
      chromiumOptions: {disableWebSecurity: true},
      onProgress: ({progress}) => { job.progress = Math.max(10, Math.min(98, Math.round(10 + progress * 88))); },
    });
    const stats = await fs.stat(outputLocation);
    if (!stats.isFile() || stats.size <= 0) throw new Error('Không tìm thấy video đầu ra hợp lệ.');
    job.status = 'complete';
    job.stage = 'Ready!';
    job.progress = 100;
    job.filename = filename;
    job.size = stats.size;
    job.downloadUrl = `/api/download/${encodeURIComponent(filename)}`;
    job.outputUrl = `/output/${encodeURIComponent(filename)}`;
  } catch (error) {
    console.error('[RENDER ERROR]', {message: error.message, stack: error.stack, composition: 'ArticleShort', outputPath: outputLocation});
    job.status = 'failed';
    job.stage = 'Video rendering failed.';
    job.error = `Xuất video thất bại: ${error.message || 'Lỗi không xác định.'}`;
  }
}

export function pruneJobs(maxAgeMs = 24 * 60 * 60 * 1000) {
  const now = Date.now();
  for (const [id, job] of jobs) if (now - job.createdAt > maxAgeMs && job.status !== 'rendering') jobs.delete(id);
}
