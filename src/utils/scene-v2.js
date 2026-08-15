import {getSceneImage, getSecondarySceneImage} from './media.js';

export const SUBTITLE_STYLES = ['modern', 'minimal', 'bold', 'news', 'karaoke'];
export const TRANSITIONS = ['auto', 'crossfade', 'slide', 'zoom', 'fade', 'none'];

export function createSubtitlePhrases(narration = '', duration = 4) {
  const words = String(narration).trim().split(/\s+/u).filter(Boolean);
  if (!words.length) return [];
  const groups = [];
  let cursor = 0;
  while (cursor < words.length) {
    const remaining = words.length - cursor;
    const size = remaining <= 7 ? remaining : Math.min(7, Math.max(3, /[,.!?;:]$/u.test(words[cursor + 4] || '') ? 5 : 6));
    groups.push(words.slice(cursor, cursor + size).join(' '));
    cursor += size;
  }
  const weights = groups.map((text) => Math.max(1, text.split(/\s+/u).length + (/[.!?]$/u.test(text) ? .7 : 0)));
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);
  let time = 0;
  return groups.map((text, index) => {
    const phraseDuration = duration * weights[index] / totalWeight;
    const phrase = {text, start: time, end: Math.min(duration, time + phraseDuration)};
    time += phraseDuration;
    return phrase;
  });
}

export function normalizeScene(scene = {}, index = 0) {
  const primary = getSceneImage(scene);
  const secondary = getSecondarySceneImage(scene);
  const duration = Math.max(2, Number(scene.duration) || 4, scene.narrationDuration ? Number(scene.narrationDuration) + .45 : 0);
  const media = Array.isArray(scene.media) && scene.media.length
    ? scene.media
    : [primary, secondary].filter(Boolean).map((url, mediaIndex, items) => ({type: 'image', url, start: duration * mediaIndex / items.length, duration: duration / items.length, fit: scene.imageFit || 'cover', focusX: Number(scene.focusX ?? 50), focusY: Number(scene.focusY ?? 50), zoom: Number(scene.zoom ?? 1)}));
  return {
    ...scene,
    id: scene.id || `scene-${index + 1}`,
    locked: scene.locked === true,
    media,
    transition: TRANSITIONS.includes(scene.transition) ? scene.transition : 'auto',
    subtitleStyle: SUBTITLE_STYLES.includes(scene.subtitleStyle) ? scene.subtitleStyle : 'modern',
    imageFit: scene.imageFit || 'cover', focusX: Number(scene.focusX ?? 50), focusY: Number(scene.focusY ?? 50),
    zoom: Math.min(1.5, Math.max(1, Number(scene.zoom) || 1)), motionIntensity: Number(scene.motionIntensity ?? .6),
    duration,
    subtitles: createSubtitlePhrases(scene.narration, Number(scene.narrationDuration) || duration),
  };
}

export const normalizeProject = (project) => project ? {
  ...project,
  scenes: (project.scenes || []).map(normalizeScene),
  subtitleSettings: {enabled: true, style: 'modern', ...(project.subtitleSettings || {})},
  videoConfig: {preset: 'vertical', quality: 'standard', stylePreset: 'auto', ...(project.videoConfig || {})},
} : project;

export function validateVideoProject(project) {
  const errors = []; const warnings = [];
  if (!project?.scenes?.length) errors.push('Video chưa có cảnh nào.');
  for (const [index, scene] of (project?.scenes || []).entries()) {
    if (!Number.isFinite(Number(scene.duration)) || Number(scene.duration) <= 0) errors.push(`Cảnh ${index + 1} có thời lượng không hợp lệ.`);
    if (project.audioSettings?.voiceEnabled !== false && !scene.audio) errors.push(`Cảnh ${index + 1} chưa có giọng đọc.`);
    if (!getSceneImage(scene) && !(scene.media || []).length) warnings.push(`Cảnh ${index + 1} không có hình ảnh.`);
    if (project.subtitleSettings?.enabled !== false && !(scene.subtitles || []).length) warnings.push(`Cảnh ${index + 1} chưa có timing phụ đề.`);
  }
  return {valid: errors.length === 0, errors, warnings, checks: [`${project?.scenes?.length || 0} cảnh`, 'Thời lượng hợp lệ', project?.audioSettings?.voiceEnabled === false ? 'Giọng đọc đã tắt' : 'Giọng đọc đã sẵn sàng', 'Thư mục đầu ra sẵn sàng']};
}
