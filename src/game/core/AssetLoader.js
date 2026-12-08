import * as THREE from "three";

// Group assets by priority: Maze assets load first, other rooms load after
export const ASSET_MANIFEST = {
    maze: [
        "/textures/Stonewall.png",
        "/textures/Stonewalls2.jpg"
    ],
    otherRooms: [
        "/textures/Grass.png",
        "/textures/Water.png"
    ],
};

class AssetLoader {
    constructor() {
        this.textureLoader = new THREE.TextureLoader();
        this.textureCache = new Map(); // path -> Promise<THREE.Texture>
    }

    /**
     * Warms the browser HTTP cache without needing a WebGL context.
     */
    async preloadForNextPage() {
        const prefetchPathss = async (paths) => {
            await Promise.allSettled(
                paths.map((path) =>
                    fetch(path, { cache: "force-cache", priority: "low" }).catch(() => null)
                )
            );
        };

        // Prioritize Maze assets first so the starting room is 100% cached
        await prefetchPathss(ASSET_MANIFEST.maze);

        // Warm the browser cache for all other rooms in the background
        await prefetchPathss(ASSET_MANIFEST.otherRooms);
    }

    /**
     * Dedupes requests and returns cached THREE.Texture instances instantly.
     */
    loadTexture(path, { colorSpace = THREE.SRGBColorSpace } = {}) {
        if (!this.textureCache.has(path)) {
            const promise = this.textureLoader.loadAsync(path).then((tex) => {
                tex.colorSpace = colorSpace;
                return tex;
            });
            this.textureCache.set(path, promise);
        }
        return this.textureCache.get(path);
    }

    /**
     * Pre-decodes a batch of textures into GPU-ready THREE.Texture objects
     * so background rooms don't stall when constructed.
     */
    async preloadTextures(paths) {
        await Promise.allSettled(paths.map((path) => this.loadTexture(path)));
    }
}

export const assetLoader = new AssetLoader();