import {normalizeProject, normalizeScene} from './scene-v2.js';
import {getSceneImage} from './media.js';

export const QUALITY_THRESHOLDS = {headlineChars: 70, bodyChars: 130, longScene: 7, veryLongScene: 11, maxImageReuse: 2};
const rotation = ['cinematic', 'split', 'stat', 'overlay', 'editorial', 'focus', 'minimal', 'bottomCard'];
const words = (value = '') => String(value).toLocaleLowerCase('vi').match(/[\p{L}\p{N}]+/gu) || [];
const shortText = (value, maxWords) => { const list = String(value || '').trim().split(/\s+/u); return list.length <= maxWords ? list.join(' ') : list.slice(0, maxWords).join(' '); };

export function analyzeVideoQuality(input) {
  const project = normalizeProject(input); const warnings = []; const suggestions = []; const sceneReports = [];
  const imageUsage = new Map(); let deductions = 0;
  project.scenes.forEach((scene, index) => {
    const issues = []; const image = getSceneImage(scene); if (image) imageUsage.set(image, (imageUsage.get(image) || 0) + 1);
    if (scene.headline?.length > QUALITY_THRESHOLDS.headlineChars) issues.push('Tiêu đề quá dài');
    if (scene.text?.length > QUALITY_THRESHOLDS.bodyChars) issues.push('Nội dung trên màn hình quá dày');
    if (scene.duration > QUALITY_THRESHOLDS.longScene && (scene.media?.length || (image ? 1 : 0)) < 2) issues.push('Cảnh dài nhưng chỉ có một hình ảnh');
    if (!image && !scene.media?.length && !['minimal', 'stat', 'quote'].includes(scene.layout)) issues.push('Thiếu hình ảnh phù hợp');
    if (index > 1 && project.scenes[index - 1].layout === scene.layout && project.scenes[index - 2].layout === scene.layout) issues.push('Bố cục lặp quá nhiều');
    if (!scene.subtitles?.length && project.subtitleSettings?.enabled !== false) issues.push('Chưa có timing phụ đề');
    if (!scene.audio && project.audioSettings?.voiceEnabled !== false) issues.push('Thiếu giọng đọc');
    if (scene.duration < Number(scene.narrationDuration || 0) + .15) issues.push('Thời lượng có thể cắt lời đọc');
    if (scene.locked && issues.length) suggestions.push(`Cảnh ${index + 1} đang khóa: ${issues.join(', ')}.`);
    else if (issues.length) warnings.push(`Cảnh ${index + 1}: ${issues.join(', ')}.`);
    deductions += issues.length * 3;
    sceneReports.push({sceneId: scene.id, index, score: Math.max(45, 100 - issues.length * 12), issues, locked: scene.locked});
  });
  for (const [, count] of imageUsage) if (count > QUALITY_THRESHOLDS.maxImageReuse) { deductions += (count - 2) * 4; warnings.push('Một hình ảnh đang được sử dụng quá nhiều lần.'); }
  const narration = project.scenes.map((scene) => scene.narration || '').join(' '); const openings = project.scenes.map((scene) => words(scene.narration)[0]).filter(Boolean); const dominant = openings.filter((word) => openings.filter((item) => item === word).length > project.scenes.length * .4);
  if (new Set(dominant).size) { deductions += 5; suggestions.push('Nên thay đổi cách mở đầu giữa các đoạn lời dẫn.'); }
  if (/(tóm tắt bài viết|cảm ơn.*đã xem|subscribe)/iu.test(narration)) { deductions += 8; warnings.push('Lời kết còn mang tính máy móc.'); }
  const score = Math.max(0, Math.min(100, 100 - deductions));
  return {score, warnings, suggestions, autoFixable: warnings.filter((warning) => !warning.includes('Thiếu giọng đọc')).length, sceneReports};
}

export function optimizeSceneQuality(inputScene, {articleImages = [], index = 0, previousLayout = null} = {}) {
  const scene = normalizeScene(inputScene, index); if (scene.locked) return scene;
  const targetDuration = scene.purpose === 'hook' ? 4.5 : scene.purpose === 'ending' ? 6 : scene.layout === 'stat' ? 4.8 : 5.7 + index % 3 * .65;
  const duration = Math.max(Number(scene.narrationDuration || 0) + .18, targetDuration);
  let layout = scene.layout;
  if (!layout || layout === 'auto' || layout === previousLayout) layout = /\d/u.test(`${scene.headline} ${scene.text}`) ? 'stat' : rotation[index % rotation.length];
  let media = [...(scene.media || [])];
  const desiredMedia = duration > QUALITY_THRESHOLDS.veryLongScene ? 3 : duration > QUALITY_THRESHOLDS.longScene ? 2 : 1;
  for (const image of articleImages) {
    if (media.length >= desiredMedia) break;
    const url = image.publicUrl || image.imageUrl || image.url; if (url && !media.some((item) => item.url === url)) media.push({type: 'image', url});
  }
  media = media.slice(0, Math.max(desiredMedia, media.length)).map((item, mediaIndex, items) => ({...item, start: duration * mediaIndex / items.length, duration: duration / items.length, focusX: item.focusX ?? 50, focusY: item.focusY ?? 35, zoom: Math.min(1.18, Number(item.zoom || 1.03))}));
  return {...scene, headline: shortText(scene.headline, 10), text: shortText(scene.text, 20), duration: Math.round(duration * 10) / 10, layout, media, transition: layout === 'stat' ? 'zoom' : 'crossfade', motionIntensity: media.length ? .5 : 0, imagePosition: `${scene.focusX ?? 50}% ${scene.focusY ?? 35}%`};
}

export function optimizeVideoQuality(input) {
  const project = normalizeProject(input); const images = project.article?.images || []; let previousLayout = null; const fixes = [];
  const scenes = project.scenes.map((scene, index) => {
    const optimized = optimizeSceneQuality(scene, {articleImages: images, index, previousLayout});
    if (scene.locked) return scene;
    if (optimized.layout !== scene.layout) fixes.push(`Đổi bố cục Cảnh ${index + 1}`);
    if (optimized.media.length > (scene.media?.length || 0)) fixes.push(`Thêm B-roll Cảnh ${index + 1}`);
    if (optimized.headline !== scene.headline) fixes.push(`Rút tiêu đề Cảnh ${index + 1}`);
    previousLayout = optimized.layout; return optimized;
  });
  const next = {...project, scenes, audioSettings: {...project.audioSettings, musicVolume: Math.min(.13, Number(project.audioSettings?.musicVolume ?? .11))}};
  return {project: next, fixes, report: analyzeVideoQuality(next)};
}
