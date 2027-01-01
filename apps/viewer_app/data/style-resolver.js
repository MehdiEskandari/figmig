/**
 * Style resolution utilities
 * Handles style lookup and inheritance
 */

/**
 * Create style resolver helpers
 * @param {Object} data - Manifest data with styles
 * @returns {Object} Style resolver functions
 */
export function createStyleResolver(data) {
  const stylesById = new Map();

  // Index styles by ID
  if (data.styles) {
    for (const style of data.styles) {
      if (style.id) {
        stylesById.set(style.id, style);
      }
    }
  }

  return {
    /**
     * Get style by ID
     */
    getStyle(styleId) {
      return stylesById.get(styleId) || null;
    },

    /**
     * Get fill style
     */
    getFillStyle(styleId) {
      const style = stylesById.get(styleId);
      return style?.type === 'FILL' ? style : null;
    },

    /**
     * Get stroke style
     */
    getStrokeStyle(styleId) {
      const style = stylesById.get(styleId);
      return style?.type === 'STROKE' ? style : null;
    },

    /**
     * Get text style
     */
    getTextStyle(styleId) {
      const style = stylesById.get(styleId);
      return style?.type === 'TEXT' ? style : null;
    },

    /**
     * Get effect style
     */
    getEffectStyle(styleId) {
      const style = stylesById.get(styleId);
      return style?.type === 'EFFECT' ? style : null;
    },

    /**
     * Get grid style
     */
    getGridStyle(styleId) {
      const style = stylesById.get(styleId);
      return style?.type === 'GRID' ? style : null;
    },

    /**
     * Get all styles
     */
    getAllStyles() {
      return Array.from(stylesById.values());
    },

    /**
     * Get styles by type
     */
    getStylesByType(type) {
      const results = [];
      for (const style of stylesById.values()) {
        if (style.type === type) {
          results.push(style);
        }
      }
      return results;
    },

    /**
     * Find styles by name
     */
    findStylesByName(pattern) {
      const query = String(pattern || '').trim().toLowerCase();
      if (!query) return [];

      const results = [];
      for (const style of stylesById.values()) {
        if (String(style?.name || '').toLowerCase().includes(query)) {
          results.push(style);
        }
      }
      return results;
    },

    /**
     * Get style name
     */
    getStyleName(styleId) {
      const style = stylesById.get(styleId);
      return style?.name || '';
    },

    /**
     * Check if style exists
     */
    hasStyle(styleId) {
      return stylesById.has(styleId);
    },

    /**
     * Count styles by type
     */
    countByType(type) {
      let count = 0;
      for (const style of stylesById.values()) {
        if (style.type === type) {
          count++;
        }
      }
      return count;
    }
  };
}

/**
 * Style type constants
 */
export const StyleTypes = {
  FILL: 'FILL',
  STROKE: 'STROKE',
  TEXT: 'TEXT',
  EFFECT: 'EFFECT',
  GRID: 'GRID'
};

/**
 * Paint helpers
 */
export const PaintHelpers = {
  /**
   * Check if paint is solid color
   */
  isSolidColor(paint) {
    return paint?.type === 'SOLID';
  },

  /**
   * Check if paint is gradient
   */
  isGradient(paint) {
    const type = paint?.type;
    return type === 'GRADIENT_LINEAR' ||
           type === 'GRADIENT_RADIAL' ||
           type === 'GRADIENT_ANGULAR' ||
           type === 'GRADIENT_DIAMOND';
  },

  /**
   * Check if paint is image
   */
  isImage(paint) {
    return paint?.type === 'IMAGE';
  },

  /**
   * Get paint opacity
   */
  getOpacity(paint) {
    return typeof paint?.opacity === 'number' ? paint.opacity : 1;
  },

  /**
   * Get paint visibility
   */
  isVisible(paint) {
    return paint?.visible !== false;
  },

  /**
   * Get paint blend mode
   */
  getBlendMode(paint) {
    return paint?.blendMode || 'NORMAL';
  }
};

/**
 * Effect helpers
 */
export const EffectHelpers = {
  /**
   * Check if effect is shadow
   */
  isShadow(effect) {
    const type = effect?.type;
    return type === 'DROP_SHADOW' || type === 'INNER_SHADOW';
  },

  /**
   * Check if effect is blur
   */
  isBlur(effect) {
    const type = effect?.type;
    return type === 'LAYER_BLUR' || type === 'BACKGROUND_BLUR';
  },

  /**
   * Get effect visibility
   */
  isVisible(effect) {
    return effect?.visible !== false;
  },

  /**
   * Get effect radius
   */
  getRadius(effect) {
    return effect?.radius || 0;
  }
};
