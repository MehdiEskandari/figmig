/**
 * Image management utilities
 * Handles image cache, loading, and resolution
 */

/**
 * Create image manager helpers
 * @param {Object} data - Manifest data with image map
 * @returns {Object} Image manager functions
 */
export function createImageManager(data) {
  const imageMap = new Map();

  // Index images
  if (data.imageMap) {
    for (const [key, value] of Object.entries(data.imageMap)) {
      imageMap.set(key, value);
    }
  }

  return {
    /**
     * Get image URL by hash
     */
    getImageUrl(imageHash) {
      return imageMap.get(imageHash) || null;
    },

    /**
     * Check if image exists
     */
    hasImage(imageHash) {
      return imageMap.has(imageHash);
    },

    /**
     * Get all image hashes
     */
    getAllImageHashes() {
      return Array.from(imageMap.keys());
    },

    /**
     * Get all image URLs
     */
    getAllImageUrls() {
      return Array.from(imageMap.values());
    },

    /**
     * Get total image count
     */
    getImageCount() {
      return imageMap.size;
    },

    /**
     * Get images for node
     */
    getNodeImages(node) {
      const images = [];

      // Check fills
      if (Array.isArray(node.fills)) {
        for (const fill of node.fills) {
          if (fill.type === 'IMAGE' && fill.imageHash) {
            const url = this.getImageUrl(fill.imageHash);
            if (url) {
              images.push({
                hash: fill.imageHash,
                url: url,
                source: 'fill',
                scaleMode: fill.scaleMode,
                imageTransform: fill.imageTransform
              });
            }
          }
        }
      }

      return images;
    },

    /**
     * Check if node has images
     */
    nodeHasImages(node) {
      if (Array.isArray(node.fills)) {
        return node.fills.some(fill => fill.type === 'IMAGE' && fill.imageHash);
      }
      return false;
    },

    /**
     * Get image metadata
     */
    getImageMetadata(imageHash) {
      const url = this.getImageUrl(imageHash);
      if (!url) return null;

      return {
        hash: imageHash,
        url: url,
        // Additional metadata could be added here
      };
    },

    /**
     * Preload image
     */
    preloadImage(imageHash) {
      return new Promise((resolve, reject) => {
        const url = this.getImageUrl(imageHash);
        if (!url) {
          reject(new Error(`Image not found: ${imageHash}`));
          return;
        }

        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
        img.src = url;
      });
    },

    /**
     * Preload multiple images
     */
    async preloadImages(imageHashes) {
      const promises = imageHashes.map(hash => this.preloadImage(hash));
      return Promise.allSettled(promises);
    },

    /**
     * Get image dimensions (requires loading)
     */
    async getImageDimensions(imageHash) {
      const img = await this.preloadImage(imageHash);
      return {
        width: img.naturalWidth,
        height: img.naturalHeight
      };
    }
  };
}

/**
 * Image scale mode constants
 */
export const ImageScaleModes = {
  FILL: 'FILL',
  FIT: 'FIT',
  CROP: 'CROP',
  TILE: 'TILE',

  /**
   * Check if scale mode is fill
   */
  isFill(scaleMode) {
    return scaleMode === 'FILL';
  },

  /**
   * Check if scale mode is fit
   */
  isFit(scaleMode) {
    return scaleMode === 'FIT';
  },

  /**
   * Check if scale mode is crop
   */
  isCrop(scaleMode) {
    return scaleMode === 'CROP';
  },

  /**
   * Check if scale mode is tile
   */
  isTile(scaleMode) {
    return scaleMode === 'TILE';
  }
};

/**
 * Image transform helpers
 */
export const ImageTransform = {
  /**
   * Get transform matrix
   */
  getMatrix(transform) {
    if (!transform || !Array.isArray(transform)) {
      return [[1, 0, 0], [0, 1, 0]];
    }
    return transform;
  },

  /**
   * Check if transform is identity
   */
  isIdentity(transform) {
    const matrix = this.getMatrix(transform);
    return matrix[0][0] === 1 && matrix[0][1] === 0 && matrix[0][2] === 0 &&
           matrix[1][0] === 0 && matrix[1][1] === 1 && matrix[1][2] === 0;
  },

  /**
   * Get scale from transform
   */
  getScale(transform) {
    const matrix = this.getMatrix(transform);
    return {
      x: Math.sqrt(matrix[0][0] ** 2 + matrix[0][1] ** 2),
      y: Math.sqrt(matrix[1][0] ** 2 + matrix[1][1] ** 2)
    };
  },

  /**
   * Get translation from transform
   */
  getTranslation(transform) {
    const matrix = this.getMatrix(transform);
    return {
      x: matrix[0][2],
      y: matrix[1][2]
    };
  },

  /**
   * Get rotation from transform (in radians)
   */
  getRotation(transform) {
    const matrix = this.getMatrix(transform);
    return Math.atan2(matrix[1][0], matrix[0][0]);
  }
};

/**
 * Image cache helper
 */
export class ImageCache {
  constructor(maxSize = 500) {
    this.cache = new Map();
    this.maxSize = maxSize;
  }

  set(key, image) {
    // Simple LRU: if at capacity, remove oldest
    if (this.cache.size >= this.maxSize && !this.cache.has(key)) {
      const firstKey = this.cache.keys().next().value;
      this.cache.delete(firstKey);
    }

    this.cache.set(key, {
      image: image,
      timestamp: Date.now()
    });
  }

  get(key) {
    const entry = this.cache.get(key);
    return entry ? entry.image : null;
  }

  has(key) {
    return this.cache.has(key);
  }

  delete(key) {
    return this.cache.delete(key);
  }

  clear() {
    this.cache.clear();
  }

  size() {
    return this.cache.size;
  }
}
