import crypto from 'node:crypto';
import {extractArticle} from '../extract.js';
import {cacheArticleImages} from './image-cache.js';
import {createScenes} from './scene-generator.js';
import {addNarrationToScenes} from './tts-service.js';

const jobs = new Map();

export function getGenerationJob(id) { return jobs.get(id) || null; }

export function startGenerationJob({url, root, cacheDir, publicBaseUrl}) {
  const id = crypto.randomUUID();
  const job = {id, status: 'running', progress: 2, stage: 'Fetching article', createdAt: Date.now()};
  jobs.set(id, job);
  void run(job, {url, root, cacheDir, publicBaseUrl});
  return job;
}

async function run(job, {url, root, cacheDir, publicBaseUrl}) {
  try {
    job.stage = 'Fetching article'; job.progress = 5;
    const article = await extractArticle(url);
    job.stage = 'Understanding story'; job.progress = 18;
    article.images = await cacheArticleImages(article.images, {cacheDir, articleUrl: article.url, onProgress: (done, total) => { job.stage = 'Processing images'; job.progress = 20 + Math.round(done / Math.max(total, 1) * 18); }});
    article.mainImage = article.images[0]?.url || null;
    job.stage = 'Writing narration'; job.progress = 39;
    const planned = createScenes(article);
    job.stage = 'Planning scenes'; job.progress = 44;
    let scenes = planned.scenes;
    scenes.forEach((scene, index) => console.log(`[SCENE ${String(index + 1).padStart(2, '0')}] headline=${scene.headline} | imageUrl=${scene.imageUrl || 'none'}`));
    job.stage = 'Matching visuals'; job.progress = 48;
    scenes = await addNarrationToScenes({root, scenes, publicBaseUrl, onProgress: (done, total, stage) => { job.stage = stage; job.progress = 50 + Math.round(done / Math.max(total, 1) * 46); }});
    job.status = 'complete'; job.stage = 'Ready'; job.progress = 100;
    console.log(`[content] Strategy: ${planned.content.strategy}\n[content] Story script: ${planned.content.storyScript}`);
    job.result = {article, content: planned.content, storyScript: planned.content.storyScript, scenes, audioSettings: {voiceEnabled: true, voiceName: scenes[0]?.voiceLabel || 'Vietnamese Male — Nam Minh', voiceVolume: 1, musicUrl: null, musicVolume: .12}};
  } catch (error) {
    console.error('[generate]', error);
    job.status = 'failed'; job.stage = 'Generation failed.'; job.error = error.message || 'Video generation failed.';
  }
}

export function pruneGenerationJobs(maxAgeMs = 24 * 60 * 60 * 1000) {
  const now = Date.now();
  for (const [id, job] of jobs) if (now - job.createdAt > maxAgeMs && job.status !== 'running') jobs.delete(id);
}
