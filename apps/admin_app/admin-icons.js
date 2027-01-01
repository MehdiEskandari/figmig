(function (root) {
  'use strict';

  const ICONS = Object.freeze({
    'alert-circle': '<circle cx="12" cy="12" r="8.5"></circle><path d="M12 7.8v5.1M12 16.3h.01"></path>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"></path>',
    building: '<path d="M5 20V7l7-3 7 3v13M9 10h.01M15 10h.01M9 14h.01M15 14h.01M9 18h6"></path>',
    chart: '<path d="M5 19V10M10 19V5M15 19v-7M20 19V8"></path>',
    check: '<path d="m5 12 4 4L19 6"></path>',
    close: '<path d="m7 7 10 10M17 7 7 17"></path>',
    command: '<rect x="4" y="4" width="6" height="6" rx="1.5"></rect><rect x="14" y="4" width="6" height="6" rx="1.5"></rect><rect x="4" y="14" width="6" height="6" rx="1.5"></rect><rect x="14" y="14" width="6" height="6" rx="1.5"></rect>',
    copy: '<rect x="8" y="8" width="11" height="11" rx="2"></rect><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"></path>',
    document: '<path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12h6M9 16h6"></path>',
    edit: '<path d="m5 19 3.8-.8L19 8l-3-3L5.8 15.2 5 19Z"></path><path d="m14.5 6.5 3 3"></path>',
    'external-link': '<path d="M13 5h6v6M19 5l-9 9"></path><path d="M18 13v6H5V6h6"></path>',
    eye: '<path d="M3 12s3.2-5 9-5 9 5 9 5-3.2 5-9 5-9-5-9-5Z"></path><circle cx="12" cy="12" r="2.5"></circle>',
    'eye-off': '<path d="m4 4 16 16"></path><path d="M10.5 7.2A9.8 9.8 0 0 1 12 7c5.8 0 9 5 9 5a15.8 15.8 0 0 1-2.2 2.7M6.1 6.1C4.1 7.5 3 9.3 3 12c0 0 3.2 5 9 5 1.1 0 2.1-.2 3-.5"></path>',
    folder: '<path d="M3.5 7.5h6l2-2h9v13h-17z"></path>',
    info: '<circle cx="12" cy="12" r="8.5"></circle><path d="M12 11v5M12 8h.01"></path>',
    key: '<circle cx="8" cy="12" r="3.5"></circle><path d="M11.5 12H21M17 12v3M14 12v2"></path>',
    plus: '<path d="M12 4v16M4 12h16"></path>',
    search: '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.6-3.6"></path>',
    sessions: '<rect x="4" y="5" width="16" height="11" rx="2"></rect><path d="M9 20h6M12 16v4"></path>',
    shield: '<path d="M12 3 5 6v5c0 4.7 2.8 8.2 7 10 4.2-1.8 7-5.3 7-10V6z"></path><path d="m9 12 2 2 4-4"></path>',
    sparkles: '<path d="m12 3 1.1 3.3L16.5 7.5l-3.4 1.2L12 12l-1.1-3.3-3.4-1.2 3.4-1.2L12 3Z"></path><path d="m18 13 .8 2.2L21 16l-2.2.8L18 19l-.8-2.2L15 16l2.2-.8L18 13ZM6 13l.8 2.2L9 16l-2.2.8L6 19l-.8-2.2L3 16l2.2-.8L6 13Z"></path>',
    target: '<circle cx="12" cy="12" r="8"></circle><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3"></path>',
    telegram: '<path d="m3.5 11 16-6-4.2 14-4.1-4-2.6 2.2.5-4.6L16.7 7l-9 4.8Z"></path>',
    trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"></path>',
    user: '<circle cx="12" cy="8" r="3"></circle><path d="M5.5 20a6.5 6.5 0 0 1 13 0"></path>',
    'user-disabled': '<circle cx="11" cy="8" r="3"></circle><path d="M4.5 20a6.5 6.5 0 0 1 10-5.5M16 16l5 5M21 16l-5 5"></path>',
    warning: '<path d="M10.3 3.8 2.7 17a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"></path><path d="M12 9v4M12 16.5h.01"></path>',
    access: '<path d="M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3"></path>',
    settings: '<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z"></path>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2"></rect><path d="M10 6h4M11 18h2"></path>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="M3 10h18M7 15h3"></path>',
  });

  function escapeAttribute(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function svg(name, options = {}) {
    const body = ICONS[name] || ICONS.info;
    const className = ['admin-icon', options.className || ''].filter(Boolean).join(' ');
    const label = options.label ? ` role="img" aria-label="${escapeAttribute(options.label)}"` : ' aria-hidden="true"';
    return `<svg class="${escapeAttribute(className)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${escapeAttribute(options.strokeWidth || 1.8)}" stroke-linecap="round" stroke-linejoin="round"${label}>${body}</svg>`;
  }

  root.AdminIcons = Object.freeze({ svg });
})(typeof window !== 'undefined' ? window : globalThis);
