import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';

export const TTS_ENGINE = 'edge-tts';
export const DEFAULT_VOICE_ID = 'vi-VN-NamMinhNeural';
export const DEFAULT_VOICE_LABEL = 'Vietnamese Male — Nam Minh';
const EDGE_TTS_VERSION = '7.2.8';
const RATE = '-5%';
const PITCH = '+0Hz';
const VOLUME = '+0%';
let setupPromise;

function run(command, args, {input, timeout = 180_000} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
    const stdout = [];
    const stderr = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error(`${path.basename(command)} timed out.`)); }, timeout);
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString()});
      else reject(new Error(`${path.basename(command)} exited with code ${code}: ${Buffer.concat(stderr).toString().trim()}`));
    });
    if (input) child.stdin.end(input, 'utf8'); else child.stdin.end();
  });
}

async function exists(target) {
  try { await fs.access(target); return true; } catch { return false; }
}

function pathsFor(root) {
  const runtimeDir = path.join(root, 'models', 'edge-tts');
  const isWindows = process.platform === 'win32';
  return {
    runtimeDir,
    python: process.env.EDGE_TTS_PYTHON || path.join(runtimeDir, 'venv', isWindows ? 'Scripts' : 'bin', isWindows ? 'python.exe' : 'python'),
    ffmpeg: process.env.FFMPEG_PATH || (isWindows ? path.join(root, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffmpeg.exe') : 'ffmpeg'),
    ffprobe: process.env.FFPROBE_PATH || (isWindows ? path.join(root, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffprobe.exe') : 'ffprobe'),
    ttsCache: path.join(root, 'cache', 'tts'),
  };
}

export async function ensureTtsReady(root, onStage = () => {}) {
  setupPromise ||= (async () => {
    const locations = pathsFor(root);
    await Promise.all([fs.mkdir(locations.runtimeDir, {recursive: true}), fs.mkdir(locations.ttsCache, {recursive: true})]);
    if (!(await exists(locations.python))) {
      onStage('Installing edge-tts runtime...');
      await run('python', ['-m', 'venv', path.join(locations.runtimeDir, 'venv')], {timeout: 180_000});
    }
    try {
      await run(locations.python, ['-c', 'import edge_tts'], {timeout: 30_000});
    } catch {
      onStage('Installing edge-tts...');
      await run(locations.python, ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', `edge-tts==${EDGE_TTS_VERSION}`], {timeout: 300_000});
    }
    if (!(await exists(locations.python))) throw new Error(`Required Python runtime is missing: ${locations.python}`);
    await Promise.all([run(locations.ffmpeg, ['-version'], {timeout: 30_000}), run(locations.ffprobe, ['-version'], {timeout: 30_000})]);
    return locations;
  })();
  try { return await setupPromise; } catch (error) { setupPromise = null; throw error; }
}

export function normalizeNarration(input) {
  return String(input || '')
    .normalize('NFC')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, ' và ')
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/(\d+(?:[.,]\d+)?)\s*%/g, '$1 phần trăm')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[\uD800-\uDFFF]/g, '')
    .replace(/[|*_~`#<>{}]/g, ' ')
    .replace(/\[|\]/g, ' ')
    .replace(/([!?.,;:])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function narrationForScene(scene) {
  const headline = normalizeNarration(scene.headline);
  const body = normalizeNarration(scene.text);
  const headlineTerms = new Set(headline.toLocaleLowerCase().split(/\s+/u).filter((word) => word.length > 3));
  const bodyTerms = new Set(body.toLocaleLowerCase().split(/\s+/u).filter((word) => word.length > 3));
  const overlap = [...headlineTerms].filter((word) => bodyTerms.has(word)).length / Math.max(1, Math.min(headlineTerms.size, bodyTerms.size));
  const combined = scene.type === 'outro' || overlap > .58 || body.toLocaleLowerCase().startsWith(headline.toLocaleLowerCase()) ? body : `${headline}. ${body}`;
  const parts = combined.split(/\s+/u);
  return parts.length <= 32 ? combined : `${parts.slice(0, 32).join(' ')}.`;
}

async function probeDuration(ffprobe, filename) {
  const {stdout} = await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filename]);
  const duration = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`Could not read narration duration for ${path.basename(filename)}.`);
  return duration;
}

export async function synthesizeNarration({root, text, onStage = () => {}}) {
  const normalized = normalizeNarration(text);
  if (!normalized) throw new Error('Narration text is empty.');
  const locations = await ensureTtsReady(root, onStage);
  const hash = crypto.createHash('sha256').update(`${TTS_ENGINE}|${DEFAULT_VOICE_ID}|${RATE}|${PITCH}|${VOLUME}|${normalized}`).digest('hex').slice(0, 32);
  const output = path.join(locations.ttsCache, `${hash}.wav`);
  if (!(await exists(output))) {
    const raw = path.join(locations.ttsCache, `${hash}.edge.mp3`);
    onStage(`TTS engine: ${TTS_ENGINE} | Voice: ${DEFAULT_VOICE_ID}`);
    console.log(`[tts] TTS engine: ${TTS_ENGINE} | Voice: ${DEFAULT_VOICE_ID}`);
    try {
      let synthesisError;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          await run(locations.python, ['-m', 'edge_tts', '--voice', DEFAULT_VOICE_ID, `--rate=${RATE}`, `--pitch=${PITCH}`, `--volume=${VOLUME}`, '--text', normalized, '--write-media', raw], {timeout: 180_000});
          synthesisError = null;
          break;
        } catch (error) {
          synthesisError = error;
          await fs.rm(raw, {force: true});
          if (attempt < 3) { console.warn(`[tts] Nam Minh attempt ${attempt} failed; retrying.`); await new Promise((resolve) => setTimeout(resolve, attempt * 900)); }
        }
      }
      if (synthesisError) throw synthesisError;
      if (!(await exists(raw)) || (await fs.stat(raw)).size < 1000) throw new Error('edge-tts returned an empty audio file.');
      onStage('Normalizing Nam Minh narration...');
      await run(locations.ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', raw, '-af', 'loudnorm=I=-18:TP=-2:LRA=7', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', output], {timeout: 120_000});
    } finally {
      await fs.rm(raw, {force: true});
    }
  }
  const duration = await probeDuration(locations.ffprobe, output);
  return {engine: TTS_ENGINE, voice: DEFAULT_VOICE_ID, voiceLabel: DEFAULT_VOICE_LABEL, narration: normalized, audioUrl: `/cache/tts/${path.basename(output)}`, filename: output, duration};
}

export async function addNarrationToScenes({root, scenes, publicBaseUrl, onProgress = () => {}}) {
  const voiced = [];
  for (let index = 0; index < scenes.length; index += 1) {
    const scene = scenes[index];
    const narration = scene.narration ? normalizeNarration(scene.narration) : narrationForScene(scene);
    onProgress(index, scenes.length, `Generating Nam Minh voice ${index + 1} of ${scenes.length}...`);
    const audio = await synthesizeNarration({root, text: narration, onStage: (stage) => onProgress(index, scenes.length, stage)});
    voiced.push({...scene, narration, ttsEngine: audio.engine, voice: audio.voice, voiceLabel: audio.voiceLabel, audio: `${publicBaseUrl}${audio.audioUrl}`, narrationDuration: audio.duration, duration: Math.max(Number(scene.duration) || 3, Math.ceil((audio.duration + .45) * 10) / 10)});
  }
  onProgress(scenes.length, scenes.length, 'Nam Minh voice-over ready.');
  return voiced;
}

export async function analyzeAudioFile(root, filename) {
  const {ffmpeg, ffprobe} = pathsFor(root);
  const streams = JSON.parse((await run(ffprobe, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,sample_rate,channels', '-of', 'json', filename])).stdout).streams || [];
  const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null';
  const {stderr} = await run(ffmpeg, ['-hide_banner', '-i', filename, '-vn', '-af', 'loudnorm=I=-18:TP=-2:LRA=7:print_format=json', '-f', 'null', nullDevice], {timeout: 180_000});
  const reportText = stderr.match(/\{[\s\S]*"input_i"[\s\S]*\}/)?.[0];
  const report = reportText ? JSON.parse(reportText) : {};
  const integrated = Number.parseFloat(report.input_i);
  const truePeak = Number.parseFloat(report.input_tp);
  return {stream: streams[0] || null, integratedLoudnessDb: integrated, truePeakDb: truePeak, audible: Number.isFinite(truePeak) && truePeak > -60};
}
