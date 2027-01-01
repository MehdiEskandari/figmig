import { buildResourceSignature, normalizedGradientStops } from './batches.js';
import { collectSceneResourcesFromScene, gradientFromResource, sceneResourceIds } from './snapshot.js';

export class GpuResourceRegistry {
  constructor() {
    this.version = 0;
    this.images = new Map();
    this.imageSources = new Map();
    this.textures = new Map();
    this.gradients = new Map();
    this.validImageIds = new Set();
    this.validTextureIds = new Set();
    this.validGradientIds = new Set();
    this.sceneRef = null;
    this.manifestRef = null;
    this.signature = '';
  }

  update(scene, wasmResources = null) {
    const collected = collectSceneResourcesFromScene(scene);
    const sceneResourceSignature = buildResourceSignature({
      images: Array.from(collected.validImageIds, (id) => ({ id })),
      textures: Array.from(collected.validTextureIds, (id) => ({ id })),
      gradients: Array.from(collected.gradients.entries(), ([id, gradient]) => ({
        id,
        start: gradient.from,
        end: gradient.to,
        kind: gradient.kind,
        scaleY: gradient.scaleY,
        angle: gradient.angle,
        transform: gradient.transform,
        stops: normalizedGradientStops(gradient),
      })),
    });
    const signature = `${scene?.pageId || ''}|${buildResourceSignature(wasmResources)}|${sceneResourceSignature}`;
    if (scene === this.sceneRef && wasmResources === this.manifestRef && signature === this.signature) {
      return false;
    }
    this.sceneRef = scene;
    this.manifestRef = wasmResources;
    this.signature = signature;
    this.images = collected.images;
    this.imageSources = collected.imageSources;
    this.textures = collected.textures;
    this.gradients = collected.gradients;
    this.validImageIds = new Set([...collected.validImageIds, ...sceneResourceIds(wasmResources, 'images')]);
    this.validTextureIds = new Set([...collected.validTextureIds, ...sceneResourceIds(wasmResources, 'textures')]);
    this.validGradientIds = new Set([...collected.validGradientIds, ...sceneResourceIds(wasmResources, 'gradients')]);

    for (const gradient of Array.isArray(wasmResources?.gradients) ? wasmResources.gradients : []) {
      const id = Math.max(Math.round(Number(gradient?.id) || 0), 0);
      if (id > 0 && !this.gradients.has(id)) {
        this.gradients.set(id, gradientFromResource(gradient));
      }
    }
    this.version += 1;
    return true;
  }

  imageUrlForId(id) {
    return this.images.get(Math.max(Math.round(Number(id) || 0), 0)) || '';
  }

  sourceForImageId(id) {
    const resourceId = Math.max(Math.round(Number(id) || 0), 0);
    return this.imageSources.get(resourceId) || this.textures.get(resourceId) || null;
  }

  textureSourceForId(id) {
    return this.textures.get(Math.max(Math.round(Number(id) || 0), 0)) || null;
  }

  gradientForId(id) {
    return this.gradients.get(Math.max(Math.round(Number(id) || 0), 0)) || null;
  }
}
