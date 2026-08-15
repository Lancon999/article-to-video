export const FPS = 30;
export const TRANSITION_FRAMES = 9;

export const sceneFrames = (scene) => Math.max(1, Math.round((Number(scene.duration) || 4) * FPS));

export function getSceneStarts(scenes) {
  let cursor = 0;
  return scenes.map((scene, index) => {
    const start = cursor;
    cursor += sceneFrames(scene) - (index < scenes.length - 1 ? TRANSITION_FRAMES : 0);
    return start;
  });
}

export function getVideoDuration(scenes) {
  if (!scenes?.length) return FPS;
  return Math.max(FPS, scenes.reduce((sum, scene) => sum + sceneFrames(scene), 0) - TRANSITION_FRAMES * (scenes.length - 1));
}
