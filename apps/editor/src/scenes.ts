import { buildScene, type ImageSizeOf, type MeasureText, type Scene, type Sheet } from '@mindmap/core';

/** `root` is the key of the topic to put in the center, which is the central topic if left out. */
export type SceneOf = (sheet: Sheet, root?: string) => Scene;

/** Builds a sheet's scene once. Edits make new sheet objects, so a sheet's scene never goes out of date. */
export function createScenes(measure: MeasureText, imageSizeOf: ImageSizeOf): SceneOf {
  const scenes = new WeakMap<Sheet, Map<string, Scene>>();
  return (sheet, root = 'r') => {
    let ofSheet = scenes.get(sheet);
    if (!ofSheet) scenes.set(sheet, (ofSheet = new Map()));
    let scene = ofSheet.get(root);
    if (!scene) ofSheet.set(root, (scene = buildScene(sheet, measure, root, imageSizeOf)));
    return scene;
  };
}
