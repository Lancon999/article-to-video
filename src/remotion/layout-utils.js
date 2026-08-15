import {getSceneImage, getSecondarySceneImage} from '../utils/media.js';

export const USER_LAYOUTS = ['auto', 'overlay', 'split', 'editorial', 'minimal', 'portrait', 'cinematic', 'card', 'focus', 'stat', 'quote', 'duo', 'topText', 'bottomCard'];

export function getAutomaticLayout(scene, index = 0) {
  if (scene?.type === 'cover') return 'cinematic';
  if (getSecondarySceneImage(scene)) return 'duo';
  if (!getSceneImage(scene)) return 'minimal';
  if (/\d+(?:[.,]\d+)?\s*(?:%|phần trăm|đồng|người|cầu thủ|triệu|tỷ)/iu.test(`${scene?.headline || ''} ${scene?.text || ''}`)) return 'stat';
  if (/[“”"]/.test(`${scene?.headline || ''} ${scene?.text || ''}`)) return 'quote';
  return ['overlay', 'split', 'editorial'][Math.abs(index) % 3];
}

export function resolveSceneLayout(scene, index = 0) {
  const aliases = {caption: 'overlay', cover: 'auto'};
  const requested = aliases[scene?.layout] || scene?.layout || 'auto';
  if (requested !== 'auto' && USER_LAYOUTS.includes(requested)) return requested;
  return getAutomaticLayout(scene, index);
}
