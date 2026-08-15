import express from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import crypto from 'node:crypto';
import net from 'node:net';
import multer from 'multer';
import {extractArticle} from './extract.js';
import {cacheArticleImages} from './services/image-cache.js';
import {createScenes} from './services/scene-generator.js';
import {getRenderJob, pruneJobs, startRenderJob} from './services/render-service.js';
import {getGenerationJob, pruneGenerationJobs, startGenerationJob} from './services/generation-service.js';
import {addNarrationToScenes, narrationForScene, synthesizeNarration} from './services/tts-service.js';
import {createProjectStorage} from './services/storage/project-storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const cacheDir = path.join(root, 'cache');
const outputDir = path.join(root, 'output');
const musicDir = path.join(cacheDir, 'music');
const uploadImageDir = path.join(cacheDir, 'uploads');
const app = express();
const projectStore = createProjectStorage(root);
app.disable('x-powered-by');
app.use(express.json({limit: '2mb'}));
const mediaHeaders = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
};
app.use('/media/images', express.static(cacheDir, {maxAge: '1d', immutable: true, setHeaders: mediaHeaders}));
app.use('/cache', express.static(cacheDir, {maxAge: '1d', immutable: true, setHeaders: mediaHeaders}));
app.use('/output', express.static(outputDir, {maxAge: '1h', setHeaders: mediaHeaders}));

const upload = multer({
  storage: multer.diskStorage({destination: musicDir, filename: (_, file, callback) => callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)}),
  limits: {fileSize: 40 * 1024 * 1024, files: 1},
  fileFilter: (_, file, callback) => callback(null, /^audio\//i.test(file.mimetype) || /\.(mp3|wav|m4a|aac)$/i.test(file.originalname)),
});
const imageUpload = multer({
  storage: multer.diskStorage({destination: uploadImageDir, filename: (_, file, callback) => { const extensions = {'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif'}; callback(null, `${crypto.randomUUID()}${extensions[file.mimetype] || '.img'}`); }}),
  limits: {fileSize: 15 * 1024 * 1024, files: 1},
  fileFilter: (_, file, callback) => callback(null, ['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.mimetype)),
});

app.post('/api/generate', (req, res) => {
  const job = startGenerationJob({url: req.body?.url, root, cacheDir, publicBaseUrl: ''});
  res.status(202).json({jobId: job.id});
});

app.get('/api/generate/:jobId', (req, res) => {
  const job = getGenerationJob(req.params.jobId);
  if (!job) return res.status(404).json({error: 'Generation job not found.'});
  res.json(job);
});

app.post('/api/extract', async (req, res) => {
  try {
    const article = await extractArticle(req.body?.url);
    article.images = await cacheArticleImages(article.images, {cacheDir, articleUrl: article.url});
    article.mainImage = article.images[0]?.url || null;
    const planned = createScenes(article);
    res.json({article, content: planned.content, storyScript: planned.content.storyScript, scenes: planned.scenes});
  } catch (error) {
    console.error('[extract]', error);
    const known = /valid|HTTP|HTTPS|blocks|content|article|network|resolved|private|large|redirect/i.test(error.message || '');
    res.status(422).json({error: known ? error.message : 'Could not fetch this article.'});
  }
});

app.post('/api/render', (req, res) => {
  const {article, scenes, subtitleSettings, videoConfig, audioSettings = {voiceEnabled: true, voiceVolume: 1, musicVolume: .14}} = req.body || {};
  if (!article?.title || !Array.isArray(scenes) || scenes.length < 1 || scenes.length > 12) return res.status(400).json({error: 'Valid article and scene data are required.'});
  if (audioSettings.voiceEnabled !== false && scenes.some((scene) => !scene.audio)) return res.status(409).json({error: 'Voice generation failed or is out of date. Regenerate voice before exporting.'});
  const renderAssetUrl = (value) => {
    const asset = String(value || '');
    if (asset.startsWith('/media/') || asset.startsWith('/cache/') || asset.startsWith('/output/')) return `http://127.0.0.1:${port}${asset}`;
    if (/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(asset)) return `http://127.0.0.1:${port}${new URL(asset).pathname}`;
    if (/^https?:\/\//i.test(asset)) return asset;
    return null;
  };
  const safeScenes = scenes.map((scene) => { const resolvedImage = renderAssetUrl(scene.userSelectedImageUrl || scene.imageUrl || scene.image); const secondaryImageUrl = renderAssetUrl(scene.secondaryImageUrl); const motion = Number(scene.motionIntensity); const media = Array.isArray(scene.media) ? scene.media.map((item) => ({...item, url: renderAssetUrl(item.url)})).filter((item) => item.url) : []; return {...scene, userSelectedImageUrl: resolvedImage, imageUrl: resolvedImage, image: resolvedImage, secondaryImageUrl, audio: renderAssetUrl(scene.audio), media, imageFit: ['auto', 'cover', 'contain'].includes(scene.imageFit) ? scene.imageFit : 'auto', imagePosition: String(scene.imagePosition || '50% 50%'), motionIntensity: Number.isFinite(motion) ? Math.min(1, Math.max(0, motion)) : .6, duration: Math.min(60, Math.max(2, Number(scene.duration) || 4)), headline: String(scene.headline || ''), text: String(scene.text || ''), narration: String(scene.narration || '')}; });
  const safeAudio = {voiceEnabled: audioSettings.voiceEnabled !== false, voiceVolume: Math.min(1.5, Math.max(0, Number(audioSettings.voiceVolume) || 0)), musicUrl: renderAssetUrl(audioSettings.musicUrl), musicVolume: Math.min(.5, Math.max(0, Number(audioSettings.musicVolume) || 0))};
  console.log(`[RENDER REQUEST] scenes=${safeScenes.length} | voice=${safeAudio.voiceEnabled} | music=${Boolean(safeAudio.musicUrl)} | images=${safeScenes.filter((scene) => scene.imageUrl).length}`);
  const job = startRenderJob({article: {...article, title: String(article.title).slice(0, 300)}, scenes: safeScenes, audioSettings: safeAudio, subtitleSettings, videoConfig, root});
  res.status(202).json({jobId: job.id});
});

app.post('/api/voice', async (req, res) => {
  try {
    const scene = req.body?.scene;
    if (!scene) return res.status(400).json({error: 'Scene data is required.'});
    const narration = String(req.body?.narration || scene.narration || narrationForScene(scene)).slice(0, 700);
    const audio = await synthesizeNarration({root, text: narration});
    res.json({narration: audio.narration, ttsEngine: audio.engine, voice: audio.voice, voiceLabel: audio.voiceLabel, audio: audio.audioUrl, narrationDuration: audio.duration, duration: Math.max(Number(scene.duration) || 3, Math.ceil((audio.duration + .45) * 10) / 10)});
  } catch (error) {
    console.error('[voice]', error);
    res.status(500).json({error: 'Voice generation failed. Check the server console for details.'});
  }
});

app.post('/api/video/rebuild', async (req, res) => {
  try {
    const article = req.body?.article;
    const inputScenes = req.body?.scenes;
    const storyScript = String(req.body?.storyScript || '').trim();
    const currentVersion = Math.max(1, Number(req.body?.videoVersion) || 1);
    const storyScriptChanged = req.body?.storyScriptChanged === true;
    if (!article?.title || !Array.isArray(inputScenes) || inputScenes.length < 1) return res.status(400).json({error: 'Dữ liệu video hiện tại không hợp lệ.'});

    let scenes = inputScenes.map((scene) => ({...scene}));
    if (storyScriptChanged && storyScript) {
      const planned = createScenes(article, storyScript).scenes;
      scenes = scenes.map((scene, index) => {
        if (scene.locked) return scene;
        const narration = planned[index]?.narration || scene.narration;
        return narration === scene.narration ? scene : {...scene, narration, audio: null, narrationDuration: null};
      });
    }

    const changedVoiceScenes = [];
    if (req.body?.audioSettings?.voiceEnabled !== false) {
      for (let index = 0; index < scenes.length; index += 1) {
        if (scenes[index].audio) continue;
        const narration = String(scenes[index].narration || narrationForScene(scenes[index])).trim();
        if (!narration) throw new Error(`Scene ${index + 1} has no narration.`);
        const audio = await synthesizeNarration({root, text: narration});
        scenes[index] = {...scenes[index], narration: audio.narration, ttsEngine: audio.engine, voice: audio.voice, voiceLabel: audio.voiceLabel, audio: audio.audioUrl, narrationDuration: audio.duration, duration: Math.max(Number(scenes[index].duration) || 3, Math.ceil((audio.duration + .45) * 10) / 10)};
        changedVoiceScenes.push(scenes[index].id ?? index + 1);
      }
    }

    const totalDuration = scenes.reduce((sum, scene) => sum + Math.max(2, Number(scene.duration) || 4), 0);
    console.log(`[VIDEO REBUILD] version=${currentVersion + 1} | scenes=${scenes.length} | regeneratedVoice=${changedVoiceScenes.length} | refetch=false`);
    res.json({success: true, scenes, storyScript, totalDuration, videoVersion: currentVersion + 1, changedAssets: {voiceSceneIds: changedVoiceScenes, storyScript: storyScriptChanged}});
  } catch (error) {
    console.error('[video rebuild]', error);
    res.status(500).json({error: 'Không thể tạo lại video với các thay đổi hiện tại.'});
  }
});

app.post('/api/script/rebuild', async (req, res) => {
  try {
    const article = req.body?.article;
    const storyScript = String(req.body?.storyScript || '').trim();
    if (!article?.title || !storyScript) return res.status(400).json({error: 'Article and narration script are required.'});
    const planned = createScenes(article, storyScript);
    const scenes = await addNarrationToScenes({root, scenes: planned.scenes, publicBaseUrl: ''});
    res.json({content: planned.content, storyScript: planned.content.storyScript, scenes});
  } catch (error) {
    console.error('[script]', error);
    res.status(500).json({error: 'Could not rebuild the story and narration.'});
  }
});

app.post('/api/music', upload.single('audio'), (req, res) => {
  if (!req.file) return res.status(400).json({error: 'Choose a supported MP3, WAV, M4A, or AAC audio file.'});
  res.json({musicUrl: `/cache/music/${req.file.filename}`, name: req.file.originalname});
});

app.post('/api/media/upload', imageUpload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({error: 'Vui lòng chọn tệp JPG, PNG, WEBP hoặc AVIF hợp lệ.'});
  const stats = await fs.stat(req.file.path);
  if (!stats.isFile() || stats.size <= 0) return res.status(422).json({error: 'Tệp hình ảnh tải lên không hợp lệ.'});
  res.json({publicUrl: `/cache/uploads/${encodeURIComponent(req.file.filename)}`, localPath: req.file.path, width: null, height: null, size: stats.size});
});

app.get('/api/projects', async (_, res) => res.json({projects: await projectStore.list()}));
app.get('/api/projects/:id', async (req, res) => { const project = await projectStore.get(req.params.id); if (!project) return res.status(404).json({error: 'Không tìm thấy dự án.'}); res.json(project); });
app.post('/api/projects', async (req, res) => { try { res.json(await projectStore.save(req.body, {snapshot: req.query.snapshot === '1'})); } catch (error) { console.error('[project save]', error); res.status(422).json({error: 'Không thể lưu dự án.'}); } });
app.put('/api/projects/:id', async (req, res) => { try { res.json(await projectStore.save({...req.body, id: req.params.id}, {snapshot: req.query.snapshot === '1'})); } catch (error) { console.error('[project update]', error); res.status(422).json({error: 'Không thể cập nhật dự án.'}); } });
app.delete('/api/projects/:id', async (req, res) => res.json({success: await projectStore.remove(req.params.id)}));
app.post('/api/projects/:id/duplicate', async (req, res) => { const project = await projectStore.duplicate(req.params.id); if (!project) return res.status(404).json({error: 'Không tìm thấy dự án.'}); res.json(project); });
app.get('/api/projects/:id/snapshots', async (req, res) => res.json({snapshots: await projectStore.snapshots(req.params.id)}));
app.post('/api/projects/:id/snapshots/:version/restore', async (req, res) => { const project = await projectStore.restore(req.params.id, req.params.version); if (!project) return res.status(404).json({error: 'Không thể khôi phục phiên bản.'}); res.json(project); });

app.get('/api/diagnostics', async (_, res) => {
  const checks = {};
  const check = async (name, target) => { try { await fs.access(target); checks[name] = true; } catch { checks[name] = false; } };
  await Promise.all([
    check('ffmpeg', process.platform === 'win32' ? path.join(root, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffmpeg.exe') : '/usr/bin/ffmpeg'),
    check('ffprobe', process.platform === 'win32' ? path.join(root, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffprobe.exe') : '/usr/bin/ffprobe'),
    check('remotion', path.join(root, 'node_modules', 'remotion', 'package.json')),
    check('chromium', process.env.CHROMIUM_PATH || (process.platform === 'win32' ? path.join(root, 'node_modules', '.remotion', 'chrome-headless-shell', 'win64', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe') : '/usr/bin/chromium')),
    check('storage', path.join(root, 'projects')),
  ]);
  checks.node = true; checks.tts = true; checks.port = port;
  res.json({status: Object.entries(checks).filter(([key]) => key !== 'port').every(([, value]) => value) ? 'ok' : 'warning', ...checks});
});

app.get('/api/render/:jobId', (req, res) => {
  const job = getRenderJob(req.params.jobId);
  if (!job) return res.status(404).json({error: 'Render job not found.'});
  res.json({...job, jobId: job.id});
});

app.get('/api/download/:filename', async (req, res) => {
  const filename = path.basename(req.params.filename);
  if (!/^[a-z0-9][a-z0-9-]{1,160}\.mp4$/i.test(filename)) return res.status(400).json({error: 'Invalid filename.'});
  const target = path.join(outputDir, filename);
  try { await fs.access(target); res.download(target, filename); } catch { res.status(404).json({error: 'Rendered video not found.'}); }
});

app.get('/api/health', async (_, res) => { try { await projectStore.ensure(); res.json({status: 'ok', service: 'Article2Video', ffmpeg: true, tts: true, remotion: true, storage: true}); } catch { res.status(503).json({status: 'error', service: 'Article2Video', storage: false}); } });
app.use(express.static(path.join(root, 'dist')));
app.get(/.*/, (_, res) => res.sendFile(path.join(root, 'dist', 'index.html')));

const preferredPort = Number(process.env.PORT) || 3001;
const listenHost = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const canListen = (candidate) => new Promise((resolve) => { const probe = net.createServer(); probe.once('error', () => resolve(false)); probe.once('listening', () => probe.close(() => resolve(true))); probe.listen(candidate, '127.0.0.1'); });
let port = preferredPort;
if (!process.env.PORT) while (!(await canListen(port)) && port < preferredPort + 20) port += 1;
await Promise.all([projectStore.ensure(), fs.mkdir(musicDir, {recursive: true}), fs.mkdir(uploadImageDir, {recursive: true}), fs.mkdir(outputDir, {recursive: true})]);
// Project assets are persistent references. Only transient job metadata is pruned
// automatically; media cleanup is intentionally explicit so an old project cannot
// lose images, narration or music after a server restart.
setInterval(() => { pruneJobs(); pruneGenerationJobs(); }, 60 * 60 * 1000).unref();
app.listen(port, listenHost, () => console.log(`Article2Video listening on ${listenHost}:${port}`));
