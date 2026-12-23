import { buildScene, type MeasureText, type Scene, type Sheet } from '@mindmap/core';

/** Builds a sheet's scene once. Edits make new sheet objects, so a sheet's scene never goes out of date. */
export function createScenes(measure: MeasureText): (sheet: Sheet) => Scene {
  const scenes = new WeakMap<Sheet, Scene>();
  return sheet => {
    let scene = scenes.get(sheet);
    if (!scene) scenes.set(sheet, (scene = buildScene(sheet, measure)));
    return scene;
  };
}
