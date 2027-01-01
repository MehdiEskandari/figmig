function _userAvatarColorFor(seed) {
  const idx = hashStringToInt(String(seed || '?')) % WORKSPACE_AVATAR_PALETTE.length;
  return WORKSPACE_AVATAR_PALETTE[idx];
}

// Typed React adapters share the same identity palette as legacy dialogs.
function userAvatarModel(profile) {
  const name = profile?.display_name || profile?.name || profile?.email || '?';
  const seed = String(profile?.user_id || profile?.id || profile?.email || name);
  const { bg, color } = _userAvatarColorFor(seed);
  return { src: String(profile?.avatar_url || '').trim(), letter: String(name).trim().charAt(0).toUpperCase() || '?', background: bg, color };
}

function syncProfileChrome() {
  const name = accountProfile.name || accountProfile.email || '?';
  const palette = _userAvatarColorFor(accountProfile.user_id || accountProfile.email || name);
  window.FigmigFilesReact.updateSidebar({ profile: {
    name: accountProfile.name,
    avatar: String(accountProfile.avatar || '').trim(),
    letter: name.trim().charAt(0).toUpperCase() || '?',
    background: palette.bg, color: palette.color,
  } });
}

const workspaceMenuItems = [];
// activeWorkspaceId is the same typed session-context workspace as apiWorkspaceId.
// Typed collection filters own the query, menu values, and route-specific sorts.
window.FigmigFilesReact.initializeCollectionFilters(loadUiPrefs(), COMMUNITY_ENABLED);
const filesTabConfigs = {
  "recently-viewed": {
    label: "Recently viewed",
    ariaLabel: "Recently viewed files",
    visibleFilters: ["organizations", "files", "sort"]
  },
  "shared-files": {
    label: "Shared files",
    ariaLabel: "Shared files",
    visibleFilters: ["sharedWith", "audience", "organizations", "files", "sharedDate"]
  },
  "shared-projects": {
    label: "Shared projects",
    ariaLabel: "Shared projects",
    visibleFilters: ["sharedWith", "sharedDate"]
  }
};

const utilityMenuGroups = {
  help: [
    { id: "help-center", label: "Help Center" },
    { id: "support-forum", label: "Support Forum" },
    { id: "youtube-videos", label: "YouTube videos" },
    { id: "release-notes", label: "Release notes" },
    { id: "legal-summary", label: "Legal summary" },
    { separator: true },
    { id: "submit-feedback", label: "Submit feedback" },
    { id: "ask-community", label: "Ask the community" },
    { id: "contact-support", label: "Contact support" },
    { id: "report-abuse", label: "Report abuse" },
    { id: "change-language", label: "Change language..." }
  ]
};
const accountThemeItems = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System theme" }
];
function isValidViewMode(value) {
  return value === "grid" || value === "list";
}

function isValidFilesTab(value) {
  return window.FigmigFilesReact.isFilesTab(value);
}

function isValidThemeMode(value) {
  return value === "light" || value === "dark" || value === "system";
}

function isValidSettingsTab(value) { return window.FigmigFilesReact.isSettingsTab(value); }

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function nextId() {
  return `file-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function moreIcon() {
  return `
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.1" fill="currentColor"></circle>
      <circle cx="8" cy="8" r="1.1" fill="currentColor"></circle>
      <circle cx="12.5" cy="8" r="1.1" fill="currentColor"></circle>
    </svg>
  `;
}
