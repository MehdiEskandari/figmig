// ── M13.10: starred-docs persistence ─────────────────────────
//
// Stars are now backed by the server (`document_stars` table) via
// `/v1/me/stars` + `POST|DELETE /v1/documents/{id}/star`. We keep
// the legacy localStorage key as a fallback so bootstrap doesn't
// regress when the user is offline or hitting a 401 mid-refresh.

const STARRED_STORAGE_PREFIX = 'figma.starred.';
// currentUserId is published by the typed session context.
let starredDocIds = new Set();

async function loadStarsForUser(userId) {
  if (!userId) return new Set();
  try {
    const resp = await authFetch('/v1/me/stars');
    if (!resp.ok) throw new Error(`stars fetch failed: ${resp.status}`);
    const data = await resp.json();
    const ids = Array.isArray(data?.document_ids) ? data.document_ids : [];
    return new Set(ids);
  } catch (err) {
    console.warn('files_app: /v1/me/stars failed, falling back to localStorage', err);
    try {
      const raw = window.localStorage.getItem(`${STARRED_STORAGE_PREFIX}${userId}`);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (_err) {
      return new Set();
    }
  }
}

// Project-level star equivalent of `loadStarsForUser`. Same
// fallback shape (server-then-empty); no localStorage cache yet
// since this is a new feature.
async function loadProjectStarsForUser(userId) {
  if (!userId) return new Set();
  try {
    const resp = await authFetch('/v1/me/project-stars');
    if (!resp.ok) throw new Error(`project-stars fetch failed: ${resp.status}`);
    const data = await resp.json();
    const ids = Array.isArray(data?.project_ids) ? data.project_ids : [];
    return new Set(ids);
  } catch (err) {
    console.warn('files_app: /v1/me/project-stars failed', err);
    return new Set();
  }
}


function refreshProjectsForActiveWorkspace() { return window.FigmigFilesReact.refreshProjectCollection(); }
function loadTrashedProjectsForActiveWorkspace() { return window.FigmigFilesReact.loadProjectTrash(); }
function loadArchivedProjectsForActiveWorkspace() { return window.FigmigFilesReact.loadProjectArchive(); }

const WORKSPACE_AVATAR_PALETTE = [
  { bg: 'rgb(102, 119, 153)', color: '#fff' },
  { bg: 'rgb(151, 71, 255)',  color: '#fff' },
  { bg: 'rgb(255, 205, 41)',  color: 'rgba(0, 0, 0, 0.9)' },
  { bg: 'rgb(60, 198, 106)',  color: '#fff' },
  { bg: 'rgb(58, 161, 255)',  color: '#fff' },
  { bg: 'rgb(255, 91, 91)',   color: '#fff' },
];

function hashStringToInt(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const PLAN_LABEL_OVERRIDES = {
  free: 'Free',
  starter: 'Starter',
  pro: 'Pro',
  professional: 'Professional',
  team: 'Team',
  org: 'Org',
  organization: 'Organization',
  enterprise: 'Enterprise',
};

function planLabelFor(plan) {
  const raw = String(plan || 'free').trim().toLowerCase();
  if (PLAN_LABEL_OVERRIDES[raw]) return PLAN_LABEL_OVERRIDES[raw];
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function planToneFor(plan) {
  const raw = String(plan || 'free').trim().toLowerCase();
  if (raw === 'free' || raw === 'starter') return 'free';
  if (raw === 'pro' || raw === 'professional') return 'professional';
  if (raw === 'team' || raw === 'org' || raw === 'organization' || raw === 'enterprise')
    return 'professional';
  return 'paid';
}

// Workspaces on a paid tier hide the upgrade nags and gain the
// "Admin" sidebar link. Centralized so every check (sidebar
// render, plan-gate skip, admin-link visibility) reads from one
// source of truth.
function isPaidPlan(plan) {
  return planToneFor(plan) === 'professional';
}

// Plan of the currently-active workspace (the one apiWorkspaceId
// points at). Defaults to 'free' when the workspace list hasn't
// hydrated yet so plan-gated UI errs on the safe (gated) side.
function currentWorkspacePlan() {
  const ws = (apiWorkspaces || []).find((w) => w.id === apiWorkspaceId);
  return (ws && ws.plan) || 'free';
}

function currentWorkspaceIsPaid() {
  return isPaidPlan(currentWorkspacePlan());
}

function rebuildWorkspaceMenuFromApi() {
  // `workspaceMenuItems` is `const`, but it's a mutable array —
  // splice in-place so the existing render functions that
  // captured it keep seeing the new contents.
  workspaceMenuItems.length = 0;
  for (const ws of apiWorkspaces) {
    const palette = WORKSPACE_AVATAR_PALETTE[hashStringToInt(ws.id) % WORKSPACE_AVATAR_PALETTE.length];
    workspaceMenuItems.push({
      id: ws.id,
      label: ws.name,
      initial: (ws.name || '?').charAt(0).toUpperCase(),
      avatarBg: palette.bg,
      avatarColor: palette.color,
      planLabel: planLabelFor(ws.plan),
      planTone: planToneFor(ws.plan),
    });
  }
}

function importFile(file) { return window.FigmigFilesReact.importDesignFile(file); }

// Menu identity and focus references are read-only typed carrier aliases.
window.FigmigFilesReact.initializeCollectionViewMode(loadUiPrefs().viewMode);
const adminConsolePages = [
  { id: "dashboard", label: "Dashboard", icon: "dashboard" },
  { id: "people", label: "People", icon: "people" },
  { id: "billing", label: "Billing", icon: "billing" },
  { id: "content", label: "Content", icon: "content" },
  { id: "activity", label: "Activity", icon: "activity" },
  { id: "npm-registry", label: "npm registry", icon: "npm" },
  { id: "settings", label: "Settings", icon: "settings" },
];

function isValidAdminPage(value) { return window.FigmigFilesReact.isAdminPage(value); }
function isValidPageRoute(value) { return window.FigmigFilesReact.isFilesRoute(value); }
const runtimeParams = new URLSearchParams(window.location.search);
window.FigmigFilesReact.initializeFilesNavigation(window.location.hash, loadUiPrefs().pageRoute);
if (activePageRoute === 'org-admin') {
  const route = window.FigmigFilesReact.getFilesNavigation();
  window.FigmigFilesReact.setOrganizationRoute(route.orgId, route.orgTab);
}
// Anonymous bearer-link sharing is off for the invite-only beta unless the
// authenticated feature-flags endpoint explicitly enables it. A missing or
// failed flag fetch therefore removes every mint/revoke affordance.
// publicShareFeatureEnabled is fail-closed in the typed session context.
// Community is part of Figma's public account-settings contract.
// Keep the surface available even when the local Community backend
// is evidence-bounded to the profile-claim flow.
const COMMUNITY_ENABLED = true;
const filesMain = document.querySelector(".files-main");
const filesApp = document.querySelector(".files-app");
const grid = document.getElementById("files-grid");
const contextMenu = document.getElementById("files-context-menu");
const floatingMenu = document.getElementById("files-floating-menu");
const profileModalLayer = document.getElementById("files-profile-modal-layer");

let filesShellHasLoaded = false;
function setFilesRouteLoading(isLoading) {
  window.FigmigFilesReact.setCollectionLoading(Boolean(isLoading));
  syncFilesLoadingChrome();
}
function syncFilesLoadingChrome() {
  if (!filesRouteLoading) filesShellHasLoaded = true;
  // Only bootstrap hides the navigation. Later route requests load the grid
  // while the already usable tabs, filters and sidebar retain their geometry.
  const shellLoading = filesRouteLoading && !filesShellHasLoaded;
  if (filesApp) {
    filesApp.classList.toggle("is-files-loading", shellLoading);
  }
  if (filesMain) {
    filesMain.classList.toggle("is-files-loading", shellLoading);
    filesMain.setAttribute("aria-busy", filesRouteLoading ? "true" : "false");
  }
  if (grid) {
    grid.setAttribute("aria-busy", filesRouteLoading ? "true" : "false");
  }
}

setFilesRouteLoading(filesRouteLoading);

const pageTitleNode = document.getElementById("files-page-title");
const profileButton = document.querySelector(".profile-button");
const notificationsButton = document.querySelector('.icon-button[aria-label="Notifications"]');
const helpButton = document.querySelector(".help-button");
const allProjectsTitleMenuButton = document.querySelector("[data-all-projects-title-menu]");
const allProjectsShareButton = document.querySelector("[data-all-projects-share]");
const projectSettingsButton = document.querySelector("[data-project-settings]");
const workspaceTeamButton = document.querySelector(".workspace-team-button");
const routeTriggerButtons = Array.from(document.querySelectorAll("[data-sidebar-route]")).filter((button) => !button.closest('.files-sidebar, .files-toolbar'));
const upgradeTriggerButtons = Array.from(document.querySelectorAll("[data-open-upgrade-modal]")).filter((button) => !button.closest('.files-sidebar, .files-toolbar'));
const utilityButtons = Array.from(document.querySelectorAll("[data-floating-panel]")).filter((button) => !button.closest('.files-sidebar, .files-toolbar'));
const profileAvatarSrc = document.querySelector(".profile-avatar")?.getAttribute("src") || "";
