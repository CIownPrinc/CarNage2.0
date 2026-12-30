import type { Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { VehicleKind } from '../vehicles/vehicleCatalog';

const MODEL_PATHS: Partial<Record<VehicleKind, string>> = {
  beetle: 'models/derby-compact.glb',
  pickup: 'models/derby-heavy-pickup.glb',
  sportsCar: 'models/derby-interceptor.glb',
};

export class VehicleAssets {
  private readonly models = new Map<VehicleKind, Group>();

  async load(): Promise<void> {
    const loader = new GLTFLoader();
    const entries = Object.entries(MODEL_PATHS) as [VehicleKind, string][];
    await Promise.all(
      entries.map(async ([kind, path]) => {
        try {
          const model = await loader.loadAsync(import.meta.env.BASE_URL + path);
          this.models.set(kind, model.scene);
        } catch (error) {
          // A failed asset request still leaves the match playable with the compact fallback mesh.
          globalThis.dispatchEvent(
            new CustomEvent('carnage:asset-error', { detail: { path, error } }),
          );
        }
      }),
    );
  }

  get(kind: VehicleKind): Group | undefined {
    return this.models.get(kind);
  }

  get count(): number {
    return this.models.size;
  }
}
