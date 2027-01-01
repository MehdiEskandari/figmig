/**
 * Code Panel Module
 *
 * Provides Code tab rendering and code generation logic for the inspector.
 * Handles CSS, HTML, React, Swift, and Android code generation from Figma nodes.
 *
 * Factory: createCodePanel(context)
 *
 * Context Dependencies:
 * - state: Application state (code language, settings)
 * - currentPage: Function to get current page
 * - escapeHtml: HTML escaping function
 * - utils: Utility functions
 *
 * Public API:
 * - Panel Rendering
 *   - renderCodePanel(selectionTarget, page)
 *
 * - Code Generation
 *   - generateCSS(node)
 *   - generateHTML(node)
 *   - generateReactCode(node)
 *   - generateSwiftCode(node)
 *   - generateAndroidCode(node)
 *
 * - Style Extraction
 *   - extractPositionStyles(node)
 *   - extractLayoutStyles(node)
 *   - extractFillStyles(node)
 *   - extractStrokeStyles(node)
 *   - extractEffectStyles(node)
 *   - extractTextStyles(node)
 *
 * - Code Display
 *   - renderCodeBlock(code, language)
 *   - copyCode(code)
 *
 * Architecture:
 * - Factory pattern for clean context binding
 * - Language-specific code generators
 * - Style extraction helpers
 * - Syntax highlighting support
 */

export function createCodePanel(context) {
  const {
    state,
    currentPage,
    escapeHtml,
    utils,
  } = context;

  // ============================================================================
  // Main Panel Rendering
  // ============================================================================

  /**
   * Render the complete Code panel
   * @param {Object|null} selectionTarget - Selected node or null
   * @param {Object|null} page - Current page
   * @returns {string} Code panel HTML
   */
  function renderCodePanel(selectionTarget, page) {
    if (!selectionTarget) {
      return `
        <div class="design-panel code-panel">
          <div class="code-panel-empty">
            Select a layer to generate code.
          </div>
        </div>
      `;
    }

    const codeLanguage = getCodeLanguage();
    let code = '';

    switch (codeLanguage) {
      case 'css':
        code = generateCSS(selectionTarget);
        break;
      case 'html':
        code = generateHTML(selectionTarget);
        break;
      case 'react':
        code = generateReactCode(selectionTarget);
        break;
      case 'swift':
        code = generateSwiftCode(selectionTarget);
        break;
      case 'android':
        code = generateAndroidCode(selectionTarget);
        break;
      default:
        code = generateCSS(selectionTarget);
    }

    return `
      <div class="design-panel code-panel">
        <div class="code-panel-header">
          <select class="code-language-select" data-code-language-select>
            <option value="css" ${codeLanguage === 'css' ? 'selected' : ''}>CSS</option>
            <option value="html" ${codeLanguage === 'html' ? 'selected' : ''}>HTML</option>
            <option value="react" ${codeLanguage === 'react' ? 'selected' : ''}>React</option>
            <option value="swift" ${codeLanguage === 'swift' ? 'selected' : ''}>iOS (Swift)</option>
            <option value="android" ${codeLanguage === 'android' ? 'selected' : ''}>Android (XML)</option>
          </select>
          <button class="code-copy-button" type="button" data-code-copy title="Copy code">
            Copy
          </button>
        </div>
        ${renderCodeBlock(code, codeLanguage)}
      </div>
    `;
  }

  /**
   * Render code block with syntax highlighting
   * @param {string} code - Code to display
   * @param {string} language - Programming language
   * @returns {string} Code block HTML
   */
  function renderCodeBlock(code, language) {
    return `
      <pre class="code-block" data-language="${escapeHtml(language)}"><code>${escapeHtml(code)}</code></pre>
    `;
  }

  // ============================================================================
  // Code Language Management
  // ============================================================================

  /**
   * Get current code language
   * @returns {string} Language identifier
   */
  function getCodeLanguage() {
    return state.codeLanguage || 'css';
  }

  /**
   * Set code language
   * @param {string} language - Language identifier
   */
  function setCodeLanguage(language) {
    state.codeLanguage = language;
  }

  // ============================================================================
  // CSS Generation
  // ============================================================================

  /**
   * Generate CSS code for a node
   * @param {Object} node - Node to generate code for
   * @returns {string} CSS code
   */
  function generateCSS(node) {
    const className = nodeClassName(node);
    const styles = [];

    // Position styles
    const positionStyles = extractPositionStyles(node);
    styles.push(...positionStyles);

    // Layout styles
    const layoutStyles = extractLayoutStyles(node);
    styles.push(...layoutStyles);

    // Fill styles
    const fillStyles = extractFillStyles(node);
    styles.push(...fillStyles);

    // Stroke styles
    const strokeStyles = extractStrokeStyles(node);
    styles.push(...strokeStyles);

    // Effect styles
    const effectStyles = extractEffectStyles(node);
    styles.push(...effectStyles);

    // Text styles
    const textStyles = extractTextStyles(node);
    styles.push(...textStyles);

    return `.${className} {\n${styles.map(s => `  ${s}`).join('\n')}\n}`;
  }

  /**
   * Generate node class name
   * @param {Object} node - Node
   * @returns {string} CSS class name
   * @private
   */
  function nodeClassName(node) {
    const name = (node.name || 'layer')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return name || 'layer';
  }

  // ============================================================================
  // Style Extraction
  // ============================================================================

  /**
   * Extract position styles
   * @param {Object} node - Node
   * @returns {Array<string>} CSS declarations
   */
  function extractPositionStyles(node) {
    const styles = [];

    if (node.absoluteBoundingBox) {
      const bounds = node.absoluteBoundingBox;
      styles.push(`width: ${bounds.width}px;`);
      styles.push(`height: ${bounds.height}px;`);
    }

    if (node.rotation) {
      styles.push(`transform: rotate(${node.rotation}deg);`);
    }

    return styles;
  }

  /**
   * Extract layout styles (auto-layout)
   * @param {Object} node - Node
   * @returns {Array<string>} CSS declarations
   */
  function extractLayoutStyles(node) {
    const styles = [];

    if (node.layoutMode === 'HORIZONTAL' || node.layoutMode === 'VERTICAL') {
      styles.push('display: flex;');
      styles.push(`flex-direction: ${node.layoutMode === 'HORIZONTAL' ? 'row' : 'column'};`);

      if (node.primaryAxisAlignItems) {
        const justifyContent = {
          'MIN': 'flex-start',
          'CENTER': 'center',
          'MAX': 'flex-end',
          'SPACE_BETWEEN': 'space-between',
        }[node.primaryAxisAlignItems];
        if (justifyContent) {
          styles.push(`justify-content: ${justifyContent};`);
        }
      }

      if (node.counterAxisAlignItems) {
        const alignItems = {
          'MIN': 'flex-start',
          'CENTER': 'center',
          'MAX': 'flex-end',
        }[node.counterAxisAlignItems];
        if (alignItems) {
          styles.push(`align-items: ${alignItems};`);
        }
      }

      if (node.itemSpacing) {
        styles.push(`gap: ${node.itemSpacing}px;`);
      }

      if (node.paddingLeft || node.paddingRight || node.paddingTop || node.paddingBottom) {
        const padding = [
          node.paddingTop || 0,
          node.paddingRight || 0,
          node.paddingBottom || 0,
          node.paddingLeft || 0,
        ];
        styles.push(`padding: ${padding.map(p => `${p}px`).join(' ')};`);
      }
    }

    return styles;
  }

  /**
   * Extract fill styles
   * @param {Object} node - Node
   * @returns {Array<string>} CSS declarations
   */
  function extractFillStyles(node) {
    const styles = [];
    const fills = node.fills || [];

    const visibleFills = fills.filter(f => f.visible !== false);
    if (visibleFills.length > 0) {
      const fill = visibleFills[0];
      if (fill.type === 'SOLID' && fill.color) {
        const color = fill.color;
        const opacity = fill.opacity !== undefined ? fill.opacity : 1;
        const r = Math.round(color.r * 255);
        const g = Math.round(color.g * 255);
        const b = Math.round(color.b * 255);
        styles.push(`background-color: rgba(${r}, ${g}, ${b}, ${opacity});`);
      }
    }

    return styles;
  }

  /**
   * Extract stroke styles
   * @param {Object} node - Node
   * @returns {Array<string>} CSS declarations
   */
  function extractStrokeStyles(node) {
    const styles = [];
    const strokes = node.strokes || [];

    const visibleStrokes = strokes.filter(s => s.visible !== false);
    if (visibleStrokes.length > 0 && node.strokeWeight) {
      const stroke = visibleStrokes[0];
      if (stroke.type === 'SOLID' && stroke.color) {
        const color = stroke.color;
        const opacity = stroke.opacity !== undefined ? stroke.opacity : 1;
        const r = Math.round(color.r * 255);
        const g = Math.round(color.g * 255);
        const b = Math.round(color.b * 255);
        styles.push(`border: ${node.strokeWeight}px solid rgba(${r}, ${g}, ${b}, ${opacity});`);
      }
    }

    if (node.cornerRadius) {
      styles.push(`border-radius: ${node.cornerRadius}px;`);
    }

    return styles;
  }

  /**
   * Extract effect styles (shadows, blur)
   * @param {Object} node - Node
   * @returns {Array<string>} CSS declarations
   */
  function extractEffectStyles(node) {
    const styles = [];
    const effects = node.effects || [];

    const shadows = effects
      .filter(e => e.visible !== false && (e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW'))
      .map(effect => {
        const color = effect.color || { r: 0, g: 0, b: 0, a: 0.25 };
        const r = Math.round(color.r * 255);
        const g = Math.round(color.g * 255);
        const b = Math.round(color.b * 255);
        const a = color.a !== undefined ? color.a : 1;
        const x = effect.offset?.x || 0;
        const y = effect.offset?.y || 0;
        const blur = effect.radius || 0;
        const spread = effect.spread || 0;
        const inset = effect.type === 'INNER_SHADOW' ? 'inset ' : '';
        return `${inset}${x}px ${y}px ${blur}px ${spread}px rgba(${r}, ${g}, ${b}, ${a})`;
      });

    if (shadows.length > 0) {
      styles.push(`box-shadow: ${shadows.join(', ')};`);
    }

    return styles;
  }

  /**
   * Extract text styles
   * @param {Object} node - Node
   * @returns {Array<string>} CSS declarations
   */
  function extractTextStyles(node) {
    const styles = [];

    if (node.type === 'TEXT' && node.style) {
      const style = node.style;

      if (style.fontFamily) {
        styles.push(`font-family: '${style.fontFamily}', sans-serif;`);
      }

      if (style.fontSize) {
        styles.push(`font-size: ${style.fontSize}px;`);
      }

      if (style.fontWeight) {
        styles.push(`font-weight: ${style.fontWeight};`);
      }

      if (style.lineHeightPx) {
        styles.push(`line-height: ${style.lineHeightPx}px;`);
      }

      if (style.letterSpacing) {
        styles.push(`letter-spacing: ${style.letterSpacing}px;`);
      }

      if (style.textAlignHorizontal) {
        const align = {
          'LEFT': 'left',
          'CENTER': 'center',
          'RIGHT': 'right',
          'JUSTIFIED': 'justify',
        }[style.textAlignHorizontal];
        if (align) {
          styles.push(`text-align: ${align};`);
        }
      }
    }

    return styles;
  }

  // ============================================================================
  // HTML Generation
  // ============================================================================

  /**
   * Generate HTML code for a node
   * @param {Object} node - Node to generate code for
   * @returns {string} HTML code
   */
  function generateHTML(node) {
    const className = nodeClassName(node);
    const tagName = node.type === 'TEXT' ? 'p' : 'div';
    const content = node.type === 'TEXT' ? escapeHtml(node.characters || '') : '';

    return `<${tagName} class="${className}">${content}</${tagName}>`;
  }

  // ============================================================================
  // React Generation
  // ============================================================================

  /**
   * Generate React component code for a node
   * @param {Object} node - Node to generate code for
   * @returns {string} React code
   */
  function generateReactCode(node) {
    const componentName = (node.name || 'Component')
      .replace(/[^a-zA-Z0-9]+/g, '')
      .replace(/^[0-9]/, 'Component$&');

    const className = nodeClassName(node);
    const tagName = node.type === 'TEXT' ? 'p' : 'div';
    const content = node.type === 'TEXT' ? node.characters || '' : '';

    return `function ${componentName}() {
  return (
    <${tagName} className="${className}">
      ${content}
    </${tagName}>
  );
}`;
  }

  // ============================================================================
  // Swift Generation
  // ============================================================================

  /**
   * Generate Swift (iOS) code for a node
   * @param {Object} node - Node to generate code for
   * @returns {string} Swift code
   */
  function generateSwiftCode(node) {
    return `// iOS (Swift) code generation
// Not yet implemented`;
  }

  // ============================================================================
  // Android Generation
  // ============================================================================

  /**
   * Generate Android XML code for a node
   * @param {Object} node - Node to generate code for
   * @returns {string} Android XML code
   */
  function generateAndroidCode(node) {
    return `<!-- Android (XML) code generation -->
<!-- Not yet implemented -->`;
  }

  // ============================================================================
  // Code Actions
  // ============================================================================

  /**
   * Copy code to clipboard
   * @param {string} code - Code to copy
   * @returns {Promise<boolean>} True if successful
   */
  async function copyCode(code) {
    try {
      await navigator.clipboard.writeText(code);
      return true;
    } catch (err) {
      console.error('Failed to copy code:', err);
      return false;
    }
  }

  // ============================================================================
  // Public API
  // ============================================================================

  return {
    // Panel rendering
    renderCodePanel,
    renderCodeBlock,

    // Language management
    getCodeLanguage,
    setCodeLanguage,

    // Code generation
    generateCSS,
    generateHTML,
    generateReactCode,
    generateSwiftCode,
    generateAndroidCode,

    // Style extraction
    extractPositionStyles,
    extractLayoutStyles,
    extractFillStyles,
    extractStrokeStyles,
    extractEffectStyles,
    extractTextStyles,

    // Actions
    copyCode,
  };
}
