export const DESIGN_FILL_SWATCHES = [
  { hex: 'FFFFFF' }, { hex: '535862' }, { hex: 'E9EAEB' }, { hex: '0A0D12', opacity: 0.95 }, { hex: 'A4A7AE' }, { hex: '181D27', bordered: true }, { hex: '000000', bordered: true }, { hex: '414651' }, { hex: 'FAFAFA' },
  { hex: '007AFF', opacity: 0.8 }, { hex: '717680' }, { hex: 'D5D7DA' }, { hex: 'F5F5F5' }, { hex: '0A0D12', opacity: 0.82 }, { hex: '007AFF' }, { hex: '17B26A' }, { hex: 'FDFDFD' }, { hex: 'F9F5FF' },
  { hex: 'F8F8F4' }, { hex: 'E9D7FE' }, { hex: '7F56D9' }, { hex: '007AFF', opacity: 0.85 }, { hex: '000000', opacity: 0.8 }, { hex: '000000', opacity: 0.9 }, { hex: '000000', opacity: 0.92 }, { hex: 'FEF6EE' }, { hex: 'F9DBAF' },
  { hex: 'B93815' }, { hex: 'B692F6' }, { hex: '0A0D12', opacity: 0.9 }, { hex: '079455' }, { hex: '000000', opacity: 0.75 }, { hex: '000000', opacity: 1 }, { hex: 'EFF8FF' }, { hex: 'ECFDF3' }, { hex: 'B2DDFF' },
  { hex: 'AEAEB2' }, { hex: 'ABEFC6' }, { hex: '1E1E1E', bordered: true }, { hex: '175CD3' }, { hex: '067647' },
];

export const STROKE_ALIGN_OPTIONS = [
  { value: 'CENTER', label: 'Center', icon: 'strokeCenter' },
  { value: 'INSIDE', label: 'Inside', icon: 'strokeInside' },
  { value: 'OUTSIDE', label: 'Outside', icon: 'strokeOutside' },
];

export const STROKE_ENDPOINT_OPTIONS = [
  { value: 'NONE', label: 'None', icon: 'strokeEndpointNone' },
  { value: 'ROUND', label: 'Round', icon: 'strokeEndpointRound' },
  { value: 'SQUARE', label: 'Square', icon: 'strokeEndpointSquare' },
  { divider: true },
  { value: 'ARROW_LINES', label: 'Line arrow', icon: 'strokeEndpointArrowLines' },
  { value: 'ARROW_EQUILATERAL', label: 'Triangle arrow', icon: 'strokeEndpointArrowEquilateral' },
  { value: 'TRIANGLE_FILLED', label: 'Reversed triangle', icon: 'strokeEndpointTriangleFilled' },
  { value: 'CIRCLE_FILLED', label: 'Circle arrow', icon: 'strokeEndpointCircleFilled' },
  { value: 'DIAMOND_FILLED', label: 'Diamond arrow', icon: 'strokeEndpointDiamondFilled' },
];

export const MASK_TYPE_OPTIONS = [
  { value: 'ALPHA', label: 'Alpha (use transparency)' },
  { value: 'VECTOR', label: 'Vector (use shape outlines)' },
  { value: 'LUMINANCE', label: 'Luminance (use brightness)' },
];

export const STROKE_JOIN_OPTIONS = [
  { value: 'MITER', label: 'Miter', icon: 'strokeJoinMiter' },
  { value: 'ROUND', label: 'Round', icon: 'strokeJoinRound' },
  { value: 'BEVEL', label: 'Bevel', icon: 'strokeJoinBevel' },
];

export const STROKE_SIDE_OPTIONS = [
  { value: 'top', label: 'Top' },
  { value: 'right', label: 'Right' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
];


export const APPEARANCE_BLEND_MODE_GROUPS = [
  [
    { value: 'PASS_THROUGH', label: 'Pass through' },
    { value: 'NORMAL', label: 'Normal' },
  ],
  [
    { value: 'DARKEN', label: 'Darken' },
    { value: 'MULTIPLY', label: 'Multiply' },
    { value: 'PLUS_DARKER', label: 'Plus darker' },
    { value: 'COLOR_BURN', label: 'Color burn' },
  ],
  [
    { value: 'LIGHTEN', label: 'Lighten' },
    { value: 'SCREEN', label: 'Screen' },
    { value: 'PLUS_LIGHTER', label: 'Plus lighter' },
    { value: 'COLOR_DODGE', label: 'Color dodge' },
  ],
  [
    { value: 'OVERLAY', label: 'Overlay' },
    { value: 'SOFT_LIGHT', label: 'Soft light' },
    { value: 'HARD_LIGHT', label: 'Hard light' },
  ],
  [
    { value: 'DIFFERENCE', label: 'Difference' },
    { value: 'EXCLUSION', label: 'Exclusion' },
  ],
  [
    { value: 'HUE', label: 'Hue' },
    { value: 'SATURATION', label: 'Saturation' },
    { value: 'COLOR', label: 'Color' },
    { value: 'LUMINOSITY', label: 'Luminosity' },
  ],
];

export const EFFECT_TYPE_OPTIONS = [
  { value: 'INNER_SHADOW', label: 'Inner shadow' },
  { value: 'DROP_SHADOW', label: 'Drop shadow' },
  { value: 'LAYER_BLUR', label: 'Layer blur' },
  { value: 'BACKGROUND_BLUR', label: 'Background blur' },
  { value: 'NOISE', label: 'Noise' },
  { value: 'GRAIN', label: 'Texture' },
  { value: 'GLASS', label: 'Glass' },
  { value: 'SHADER', label: 'Shader', separatorBefore: true },
];

export const EFFECT_BLEND_MODE_GROUPS = APPEARANCE_BLEND_MODE_GROUPS
  .map((group, index) => (index === 0 ? group.filter((option) => option.value === 'NORMAL') : group))
  .filter((group) => group.length);

export const FRAME_LAYOUT_OPTIONS = [
  { value: 'SECTION', label: 'Section' },
  { value: 'FRAME', label: 'Frame' },
  { value: 'GROUP', label: 'Group' },
];

export const FRAME_PRESET_GROUPS = [
  {
    id: 'phone',
    title: 'Phone',
    heading: 'Phone Presets',
    items: [
      { key: 'iphone-17', label: 'iPhone 17', width: 402, height: 874 },
      { key: 'iphone-16-17-pro', label: 'iPhone 16 & 17 Pro', width: 402, height: 874 },
      { key: 'iphone-16', label: 'iPhone 16', width: 393, height: 852 },
      { key: 'iphone-16-17-pro-max', label: 'iPhone 16 & 17 Pro Max', width: 440, height: 956 },
      { key: 'iphone-16-plus', label: 'iPhone 16 Plus', width: 430, height: 932 },
      { key: 'iphone-air', label: 'iPhone Air', width: 420, height: 912 },
      { key: 'iphone-14-15-pro-max', label: 'iPhone 14 & 15 Pro Max', width: 430, height: 932 },
      { key: 'iphone-14-15-pro', label: 'iPhone 14 & 15 Pro', width: 393, height: 852 },
      { key: 'iphone-13-14', label: 'iPhone 13 & 14', width: 390, height: 844 },
      { key: 'iphone-14-plus', label: 'iPhone 14 Plus', width: 428, height: 926 },
      { key: 'android-compact', label: 'Android Compact', width: 412, height: 917 },
      { key: 'android-medium', label: 'Android Medium', width: 700, height: 840 },
    ],
  },
  {
    id: 'tablet',
    title: 'Tablet',
    heading: 'Tablet Presets',
    items: [
      { key: 'ipad-mini-8-3', label: 'iPad mini 8.3', width: 744, height: 1133 },
      { key: 'surface-pro-8', label: 'Surface Pro 8', width: 1440, height: 960 },
      { key: 'ipad-pro-11', label: 'iPad Pro 11"', width: 834, height: 1194 },
      { key: 'ipad-pro-12-9', label: 'iPad Pro 12.9"', width: 1024, height: 1366 },
      { key: 'android-expanded', label: 'Android Expanded', width: 1280, height: 800 },
    ],
  },
  {
    id: 'desktop',
    title: 'Desktop',
    heading: 'Desktop Presets',
    banner: {
      icon: 'sites',
      title: 'Making a website?',
      message: 'Use Figmig Sites for simpler website building and publishing.',
      cta: 'Try Figmig Sites',
    },
    items: [
      { key: 'macbook-air', label: 'MacBook Air', width: 1280, height: 832 },
      { key: 'macbook-pro-14', label: 'MacBook Pro 14"', width: 1512, height: 982 },
      { key: 'macbook-pro-16', label: 'MacBook Pro 16"', width: 1728, height: 1117 },
      { key: 'desktop', label: 'Desktop', width: 1440, height: 1024 },
      { key: 'wireframes', label: 'Wireframes', width: 1440, height: 1024 },
      { key: 'tv', label: 'TV', width: 1280, height: 720 },
    ],
  },
  {
    id: 'presentation',
    title: 'Presentation',
    heading: 'Presentation Presets',
    banner: {
      icon: 'slides',
      title: 'Making a presentation?',
      message: 'Use Figmig Slides to create and share sleek presentations.',
      cta: 'Try Figmig Slides',
    },
    items: [
      { key: 'slide-16-9', label: 'Slide 16:9', width: 1920, height: 1080 },
      { key: 'slide-4-3', label: 'Slide 4:3', width: 1024, height: 768 },
    ],
  },
  {
    id: 'watch',
    title: 'Watch',
    heading: 'Watch Presets',
    items: [
      { key: 'apple-watch-series-10-42', label: 'Apple Watch Series 10 42mm', width: 187, height: 223 },
      { key: 'apple-watch-series-10-46', label: 'Apple Watch Series 10 46mm', width: 208, height: 248 },
      { key: 'apple-watch-41', label: 'Apple Watch 41mm', width: 176, height: 215 },
      { key: 'apple-watch-45', label: 'Apple Watch 45mm', width: 198, height: 242 },
      { key: 'apple-watch-44', label: 'Apple Watch 44mm', width: 184, height: 224 },
      { key: 'apple-watch-40', label: 'Apple Watch 40mm', width: 162, height: 197 },
    ],
  },
  {
    id: 'paper',
    title: 'Paper',
    heading: 'Paper Presets',
    items: [
      { key: 'a4', label: 'A4', width: 595, height: 842 },
      { key: 'a5', label: 'A5', width: 420, height: 595 },
      { key: 'a6', label: 'A6', width: 297, height: 420 },
      { key: 'letter', label: 'Letter', width: 612, height: 792 },
      { key: 'tabloid', label: 'Tabloid', width: 792, height: 1224 },
    ],
  },
  {
    id: 'social-media',
    title: 'Social media',
    heading: 'Social Media Presets',
    banner: {
      icon: 'buzz',
      title: 'Making social media assets?',
      message: 'Use Figmig Buzz to keep all your work on-brand, even after handoff.',
      cta: 'Try Figmig Buzz',
    },
    items: [
      { key: 'twitter-post', label: 'Twitter post', width: 1200, height: 675 },
      { key: 'twitter-header', label: 'Twitter header', width: 1500, height: 500 },
      { key: 'facebook-post', label: 'Facebook post', width: 1200, height: 630 },
      { key: 'facebook-cover', label: 'Facebook cover', width: 820, height: 312 },
      { key: 'instagram-post', label: 'Instagram post', width: 1080, height: 1350 },
      { key: 'instagram-story', label: 'Instagram story', width: 1080, height: 1920 },
      { key: 'dribbble-shot', label: 'Dribbble shot', width: 400, height: 300 },
      { key: 'dribbble-shot-hd', label: 'Dribbble shot HD', width: 800, height: 600 },
      { key: 'linkedin-cover', label: 'LinkedIn cover', width: 1584, height: 396 },
    ],
  },
  {
    id: 'figma-community',
    title: 'Figmig Community',
    heading: 'Figmig Presets',
    items: [
      { key: 'plugin-icon', label: 'Plugin icon', width: 128, height: 128 },
      { key: 'profile-banner', label: 'Profile banner', width: 1680, height: 240 },
      { key: 'plugin-file-cover', label: 'Plugin / file cover', width: 1920, height: 1080 },
    ],
  },
  {
    id: 'archive',
    title: 'Archive',
    heading: 'Archived Presets',
    items: [
      { key: 'iphone-13-mini', label: 'iPhone 13 mini', width: 375, height: 812 },
      { key: 'iphone-se', label: 'iPhone SE', width: 320, height: 568 },
      { key: 'iphone-13-pro-max', label: 'iPhone 13 Pro Max', width: 428, height: 926 },
      { key: 'iphone-13-13-pro', label: 'iPhone 13 / 13 Pro', width: 390, height: 844 },
      { key: 'iphone-11-pro-max', label: 'iPhone 11 Pro Max', width: 414, height: 896 },
      { key: 'iphone-11-pro-x', label: 'iPhone 11 Pro / X', width: 375, height: 812 },
      { key: 'iphone-8-plus', label: 'iPhone 8 Plus', width: 414, height: 736 },
      { key: 'iphone-8', label: 'iPhone 8', width: 375, height: 667 },
      { key: 'android-small', label: 'Android Small', width: 360, height: 640 },
      { key: 'android-large', label: 'Android Large', width: 360, height: 800 },
      { key: 'google-pixel-2', label: 'Google Pixel 2', width: 411, height: 731 },
      { key: 'google-pixel-2-xl', label: 'Google Pixel 2 XL', width: 411, height: 823 },
      { key: 'ipad-mini-5', label: 'iPad mini 5', width: 768, height: 1024 },
      { key: 'surface-pro-4', label: 'Surface Pro 4', width: 1368, height: 912 },
      { key: 'macbook', label: 'MacBook', width: 1152, height: 700 },
      { key: 'macbook-pro', label: 'MacBook Pro', width: 1440, height: 900 },
      { key: 'surface-book', label: 'Surface Book', width: 1500, height: 1000 },
      { key: 'apple-watch-42', label: 'Apple Watch 42mm', width: 156, height: 195 },
      { key: 'apple-watch-38', label: 'Apple Watch 38mm', width: 136, height: 170 },
      { key: 'imac', label: 'iMac', width: 1280, height: 720 },
      { key: 'macintosh-128k', label: 'Macintosh 128k', width: 512, height: 342 },
    ],
  },
];

export const DEFAULT_FRAME_PRESET_PANEL_GROUP_ID = FRAME_PRESET_GROUPS[0]?.id || 'phone';

export const DEFAULT_FRAME_PRESET_PANEL_SELECTION = FRAME_PRESET_GROUPS[0]?.items?.[0]?.key || '';

export const LAYOUT_DISTRIBUTION_OPTIONS = [
  { value: 'MIN', label: 'Packed', icon: 'packed' },
  { value: 'SPACE_BETWEEN', label: 'Space between', icon: 'spaceBetween' },
];

export const LAYOUT_STROKES_OPTIONS = [
  { value: 'INCLUDED', label: 'Included' },
  { value: 'EXCLUDED', label: 'Excluded' },
];

export const LAYOUT_CANVAS_STACKING_OPTIONS = [
  { value: 'FIRST_ON_TOP', label: 'First on top' },
  { value: 'LAST_ON_TOP', label: 'Last on top' },
];

export const LAYOUT_TEXT_BASELINE_OPTIONS = [
  { value: 'DISABLED', label: 'Disabled' },
  { value: 'ENABLED', label: 'Enabled' },
];

export const PROTOTYPE_DEVICE_GROUPS = [
  [
    ['No device', ''],
  ],
  [
    ['iPhone 17', '402 × 874'],
    ['iPhone 17 Pro', '402 × 874'],
    ['iPhone 17 Pro Max', '440 × 956'],
    ['iPhone Air', '420 × 912'],
    ['iPhone 16', '393 × 852'],
    ['iPhone 16 Pro', '402 × 874'],
    ['iPhone 16 Pro Max', '440 × 956'],
    ['iPhone 16 Plus', '430 × 932'],
    ['iPhone 15 Pro', '393 × 852'],
    ['iPhone 15', '393 × 852'],
    ['iPhone 15 Pro Max', '430 × 932'],
    ['iPhone 15 Plus', '430 × 932'],
    ['iPhone 14 Plus', '428 × 926'],
    ['iPhone 14 Pro Max', '430 × 932'],
    ['iPhone 14 Pro', '393 × 852'],
    ['iPhone 14', '390 × 844'],
    ['Android Compact', '412 × 917'],
    ['Android Medium', '700 × 840'],
  ],
  [
    ['iPad mini 8.3', '744 × 1133'],
    ['Surface Pro 8', '1440 × 960'],
    ['iPad Pro 11"', '834 × 1194'],
    ['iPad Pro 12.9"', '1024 × 1366'],
    ['Android Expanded', '1280 × 800'],
  ],
  [
    ['Apple Watch Series 10 42mm', '187 × 223'],
    ['Apple Watch Series 10 46mm', '208 × 248'],
    ['Apple Watch 45mm', '198 × 242'],
    ['Apple Watch 41mm', '176 × 215'],
    ['Apple Watch 44mm', '184 × 224'],
    ['Apple Watch 40mm', '162 × 197'],
  ],
  [
    ['MacBook Air', '1280 × 832'],
    ['MacBook Pro 14"', '1512 × 982'],
    ['MacBook Pro 16"', '1728 × 1117'],
    ['TV', '1280 × 720'],
  ],
  [
    ['Custom size', 'Fit'],
    ['Presentation', 'Fill'],
  ],
  [
    ['iPhone 13 Pro Max', '428 × 926'],
    ['iPhone 13 Pro', '390 × 844'],
    ['iPhone 13', '390 × 844'],
    ['iPhone X', '375 × 812'],
    ['iPhone 13 mini', '375 × 812'],
    ['iPhone 11 Pro Max', '414 × 896'],
    ['iPhone 11 Pro', '375 × 812'],
    ['iPhone 11', '414 × 896'],
    ['iPhone SE', '320 × 568'],
    ['iPhone 8 Plus', '414 × 736'],
    ['iPhone 8', '375 × 667'],
    ['Android Small', '360 × 640'],
    ['Android Large', '360 × 800'],
    ['Google Pixel 2', '411 × 731'],
    ['Google Pixel 2 XL', '411 × 823'],
    ['iPad mini', '768 × 1024'],
    ['Surface Pro 4', '1368 × 912'],
    ['iPad 9.7"', '768 × 1024'],
    ['Apple Watch 42mm', '156 × 195'],
    ['Apple Watch 38mm', '136 × 170'],
    ['Macintosh 128k', '512 × 342'],
  ],
];

export const TEXT_STYLE_PRESETS = [
  { id: 'H1-B', label: 'H1-B', fontStyle: 'Bold', fontSize: 56, lineHeight: 98 },
  { id: 'H1-H', label: 'H1-H', fontStyle: 'Heavy', fontSize: 56, lineHeight: 98 },
  { id: 'H2-B', label: 'H2-B', fontStyle: 'Bold', fontSize: 48, lineHeight: 86 },
  { id: 'H2-H', label: 'H2-H', fontStyle: 'Heavy', fontSize: 48, lineHeight: 86 },
  { id: 'H3-B', label: 'H3-B', fontStyle: 'Bold', fontSize: 40, lineHeight: 74 },
  { id: 'H3-H', label: 'H3-H', fontStyle: 'Heavy', fontSize: 40, lineHeight: 74 },
  { id: 'H4-R', label: 'H4-R', fontStyle: 'Regular', fontSize: 32, lineHeight: 60 },
  { id: 'H4-M', label: 'H4-M', fontStyle: 'Medium', fontSize: 32, lineHeight: 60 },
  { id: 'H4-B', label: 'H4-B', fontStyle: 'Bold', fontSize: 32, lineHeight: 62 },
  { id: 'H4-H', label: 'H4-H', fontStyle: 'Heavy', fontSize: 32, lineHeight: 62 },
  { id: 'Subtitle1-R', label: 'Subtitle1-R', fontStyle: 'Regular', fontSize: 24, lineHeight: 44 },
  { id: 'Subtitle1-M', label: 'Subtitle1-M', fontStyle: 'Medium', fontSize: 24, lineHeight: 44 },
  { id: 'Subtitle1-B', label: 'Subtitle1-B', fontStyle: 'Bold', fontSize: 24, lineHeight: 46 },
  { id: 'Subtitle1-H', label: 'Subtitle1-H', fontStyle: 'Heavy', fontSize: 24, lineHeight: 46 },
];

export const TEXT_DECORATION_OPTIONS = [
  { value: 'NONE', label: 'None' },
  { value: 'UNDERLINE', label: 'Underline' },
  { value: 'STRIKETHROUGH', label: 'Strikethrough' },
];

export const TEXT_CASE_OPTIONS = [
  { value: 'ORIGINAL', label: 'As typed' },
  { value: 'UPPER', label: 'Uppercase' },
  { value: 'LOWER', label: 'Lowercase' },
  { value: 'TITLE', label: 'Title case' },
];

export const TEXT_LIST_STYLE_OPTIONS = [
  { value: 'NONE', label: 'No list' },
  { value: 'BULLETED', label: 'Bulleted list' },
  { value: 'NUMBERED', label: 'Numbered list' },
];

export const TEXT_TRUNCATION_OPTIONS = [
  { value: 'NONE', label: 'No truncation' },
  { value: 'TRUNCATE', label: 'Truncation enabled' },
];

export const TEXT_VERTICAL_TRIM_OPTIONS = [
  { value: 'OFF', label: 'Off' },
  { value: 'TRIM', label: 'Trim' },
];

export const LAYOUT_GUIDE_TYPE_OPTIONS = [
  { label: 'Grid', value: 'GRID' },
  { label: 'Columns', value: 'COLUMNS' },
  { label: 'Rows', value: 'ROWS' },
];

export const LAYOUT_GUIDE_SETTINGS_TYPE_OPTIONS = [
  { label: 'Grid', value: 'GRID' },
  { label: 'Columns', value: 'COLUMNS' },
  { label: 'Rows', value: 'ROWS' },
];

export const LAYOUT_GUIDE_STRIPE_TYPE_OPTIONS = [
  { label: 'Stretch', value: 'STRETCH' },
  { label: 'Left', value: 'MIN' },
  { label: 'Center', value: 'CENTER' },
  { label: 'Right', value: 'MAX' },
];

export const EXPORT_CONSTRAINT_OPTIONS = [
  { value: '0.5x', label: '0.5x', mode: 'scale', amount: 0.5 },
  { value: '0.75x', label: '0.75x', mode: 'scale', amount: 0.75 },
  { value: '1x', label: '1x', mode: 'scale', amount: 1 },
  { value: '1.5x', label: '1.5x', mode: 'scale', amount: 1.5 },
  { value: '2x', label: '2x', mode: 'scale', amount: 2 },
  { value: '3x', label: '3x', mode: 'scale', amount: 3 },
  { value: '4x', label: '4x', mode: 'scale', amount: 4 },
  { value: '512w', label: '512w', mode: 'width', amount: 512 },
  { value: '512h', label: '512h', mode: 'height', amount: 512 },
];

export const EXPORT_FORMAT_OPTIONS = [
  { value: 'PNG', label: 'PNG' },
  { value: 'JPG', label: 'JPEG' },
  { value: 'SVG', label: 'SVG' },
  { value: 'PDF', label: 'PDF' },
];

export const EXPORT_COLOR_PROFILE_OPTIONS = [
  { value: 'sRGB (same as file)', label: 'sRGB (same as file)' },
  { value: 'sRGB', label: 'sRGB' },
  { value: 'Display P3', label: 'Display P3' },
];

export const EXPORT_RESAMPLING_OPTIONS = [
  { value: 'Detailed', label: 'Detailed' },
  { value: 'Basic', label: 'Basic' },
];
