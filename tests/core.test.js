import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeProject, normalizeScene, validateVideoProject} from '../src/utils/scene-v2.js';
import {resolveSceneLayout} from '../src/remotion/layout-utils.js';
import {getSceneImage} from '../src/utils/media.js';
import {analyzeVideoQuality} from '../src/utils/video-quality.js';

const baseScene = {id: 'scene-1', headline: 'Một tiêu đề rõ ràng', text: 'Nội dung chính', narration: 'Đây là lời dẫn kiểm thử.', duration: 4, audio: '/media/test.wav'};

test('normalizeScene repairs unsafe timing and preserves manual layout', () => {
  const scene = normalizeScene({...baseScene, duration: -1, narrationDuration: 4, layout: 'split'});
  assert.equal(scene.layout, 'split');
  assert.ok(scene.duration >= 4.45);
  assert.ok(scene.subtitles.length > 0);
});

test('layout resolver respects manual choice and auto fallback', () => {
  assert.equal(resolveSceneLayout({...baseScene, layout: 'editorial', imageUrl: '/media/a.jpg'}), 'editorial');
  assert.equal(resolveSceneLayout({...baseScene, layout: 'auto'}), 'minimal');
});

test('image resolver prioritizes manual image', () => {
  assert.equal(getSceneImage({userSelectedImageUrl: '/media/manual.jpg', imageUrl: '/media/auto.jpg'}), '/media/manual.jpg');
});

test('project normalization and preflight reject empty project', () => {
  const project = normalizeProject({article: {title: 'Test'}, scenes: [baseScene]});
  assert.equal(project.scenes.length, 1);
  assert.equal(validateVideoProject({scenes: []}).valid, false);
});

test('quality engine returns bounded score and scene report', () => {
  const report = analyzeVideoQuality({article: {title: 'Test'}, scenes: [baseScene], audioSettings: {voiceEnabled: true}});
  assert.ok(report.score >= 0 && report.score <= 100);
  assert.equal(report.sceneReports.length, 1);
});
