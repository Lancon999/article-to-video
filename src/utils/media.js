export function getSceneImage(scene) {
  return scene?.userSelectedImageUrl || scene?.imageUrl || scene?.cachedImageUrl || scene?.image || null;
}

export function getSecondarySceneImage(scene) {
  return scene?.secondaryImageUrl || null;
}
