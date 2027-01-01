/**
 * Font management utilities
 * Handles font catalog, loading, and resolution
 */

/**
 * Create font manager helpers
 * @param {Object} data - Manifest data with font information
 * @returns {Object} Font manager functions
 */
export function createFontManager(data) {
  const fontStacksMap = new Map();
  const installedFonts = new Set();
  const embeddedFonts = new Set();

  // Index font stacks
  if (data.fontStacks) {
    for (const [key, value] of Object.entries(data.fontStacks)) {
      fontStacksMap.set(key, value);
    }
  }

  // Index installed fonts
  if (data.installedFontFamilies) {
    for (const family of data.installedFontFamilies) {
      installedFonts.add(family);
    }
  }

  // Index embedded fonts
  if (data.embeddedFontFamilies) {
    for (const family of data.embeddedFontFamilies) {
      embeddedFonts.add(family);
    }
  }

  return {
    /**
     * Get font stack for a font family
     */
    getFontStack(fontFamily) {
      return fontStacksMap.get(fontFamily) || fontFamily;
    },

    /**
     * Check if font is installed locally
     */
    isInstalled(fontFamily) {
      return installedFonts.has(fontFamily);
    },

    /**
     * Check if font is embedded in document
     */
    isEmbedded(fontFamily) {
      return embeddedFonts.has(fontFamily);
    },

    /**
     * Check if font is available (installed or embedded)
     */
    isAvailable(fontFamily) {
      return installedFonts.has(fontFamily) || embeddedFonts.has(fontFamily);
    },

    /**
     * Check if font is missing
     */
    isMissing(fontFamily) {
      return !this.isAvailable(fontFamily);
    },

    /**
     * Get all font families used in document
     */
    getAllFontFamilies() {
      return Array.from(fontStacksMap.keys());
    },

    /**
     * Get all installed fonts
     */
    getInstalledFonts() {
      return Array.from(installedFonts);
    },

    /**
     * Get all embedded fonts
     */
    getEmbeddedFonts() {
      return Array.from(embeddedFonts);
    },

    /**
     * Get missing fonts
     */
    getMissingFonts() {
      const missing = [];
      for (const family of fontStacksMap.keys()) {
        if (!this.isAvailable(family)) {
          missing.push(family);
        }
      }
      return missing;
    },

    /**
     * Get font face CSS
     */
    getFontFaceCss() {
      return data.fontFaceCss || '';
    },

    /**
     * Count total fonts
     */
    getTotalFontCount() {
      return fontStacksMap.size;
    },

    /**
     * Count installed fonts
     */
    getInstalledFontCount() {
      return installedFonts.size;
    },

    /**
     * Count embedded fonts
     */
    getEmbeddedFontCount() {
      return embeddedFonts.size;
    },

    /**
     * Count missing fonts
     */
    getMissingFontCount() {
      return this.getMissingFonts().length;
    },

    /**
     * Get font fallback chain
     */
    getFontFallbackChain(fontFamily) {
      const stack = this.getFontStack(fontFamily);
      return stack.split(',').map(f => f.trim().replace(/['"]/g, ''));
    },

    /**
     * Suggest font replacement
     */
    suggestReplacement(missingFont) {
      // Simple heuristic: find similar installed font
      const installed = Array.from(installedFonts);
      const query = missingFont.toLowerCase();

      // Exact match
      for (const font of installed) {
        if (font.toLowerCase() === query) {
          return font;
        }
      }

      // Partial match
      for (const font of installed) {
        if (font.toLowerCase().includes(query) || query.includes(font.toLowerCase())) {
          return font;
        }
      }

      // Default fallback
      return 'Inter';
    }
  };
}

/**
 * Font weight helpers
 */
export const FontWeights = {
  THIN: 100,
  EXTRA_LIGHT: 200,
  LIGHT: 300,
  REGULAR: 400,
  MEDIUM: 500,
  SEMI_BOLD: 600,
  BOLD: 700,
  EXTRA_BOLD: 800,
  BLACK: 900,

  /**
   * Normalize font weight
   */
  normalize(weight) {
    const num = Number(weight);
    if (!isNaN(num)) {
      return Math.max(100, Math.min(900, Math.round(num / 100) * 100));
    }
    return 400;
  },

  /**
   * Get weight name
   */
  getName(weight) {
    const normalized = this.normalize(weight);
    const names = {
      100: 'Thin',
      200: 'Extra Light',
      300: 'Light',
      400: 'Regular',
      500: 'Medium',
      600: 'Semi Bold',
      700: 'Bold',
      800: 'Extra Bold',
      900: 'Black'
    };
    return names[normalized] || 'Regular';
  }
};

/**
 * Text decoration helpers
 */
export const TextDecoration = {
  NONE: 'NONE',
  UNDERLINE: 'UNDERLINE',
  STRIKETHROUGH: 'STRIKETHROUGH',

  /**
   * Check if text is underlined
   */
  isUnderline(decoration) {
    return decoration === 'UNDERLINE';
  },

  /**
   * Check if text is strikethrough
   */
  isStrikethrough(decoration) {
    return decoration === 'STRIKETHROUGH';
  }
};
