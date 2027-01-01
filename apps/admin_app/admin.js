(function () {
  'use strict';

  const FIGMA_API_BASE = (window.FIGMA_API_BASE || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  const ADMIN_SESSION_STORAGE_KEY = 'figma.admin_session';
  const LEGACY_ADMIN_TOKEN_STORAGE_KEY = 'figma.admin_token';
  const PAGE_SIZE = 100;
  const SEARCH_DELAY_MS = 280;
  const WORKSPACE_PLANS = ['free', 'starter', 'professional', 'team', 'enterprise'];
  const COMPACT_NAVIGATION_QUERY = '(max-width: 1120px)';

  const VIEW_META = Object.freeze({
    overview: {
      eyebrow: 'Product operations',
      title: 'Owner overview',
      description: 'Product-wide accounts, workspaces, content, jobs, and security controls in one audited console.',
      refreshLabel: 'Refresh overview',
    },
    users: {
      eyebrow: 'Identity operations',
      title: 'Users',
      description: 'Inspect every account, its product footprint, security posture, and active sessions.',
      refreshLabel: 'Refresh users',
    },
    organizations: {
      eyebrow: 'Organization operations',
      title: 'Organizations',
      description: 'Inspect the tenant layer above workspaces, including ownership, membership, content footprint, and lifecycle.',
      refreshLabel: 'Refresh organizations',
    },
    workspaces: {
      eyebrow: 'Tenant operations',
      title: 'Workspaces',
      description: 'Audit tenant scale, plans, ownership, content volume, and soft-deletion state.',
      refreshLabel: 'Refresh workspaces',
    },
    projects: {
      eyebrow: 'Project operations',
      title: 'Projects',
      description: 'Trace project membership and document footprint across every workspace, then manage archive and lifecycle state.',
      refreshLabel: 'Refresh projects',
    },
    documents: {
      eyebrow: 'Content operations',
      title: 'Documents',
      description: 'Find design and board documents across every workspace, then inspect, rename, trash, or restore them.',
      refreshLabel: 'Refresh documents',
    },
    jobs: {
      eyebrow: 'Pipeline operations',
      title: 'Jobs',
      description: 'Trace imports, exports, conversions, and thumbnail work from start through terminal output.',
      refreshLabel: 'Refresh jobs',
    },
    access: {
      eyebrow: 'Access operations',
      title: 'Access',
      description: 'Resolve pending workspace invitations and seat requests across the product with audited decisions.',
      refreshLabel: 'Refresh access',
    },
    maturity: {
      eyebrow: 'Product intelligence',
      title: 'Product health',
      description: 'Audited capability progress and live operational health, kept deliberately separate.',
      refreshLabel: 'Refresh evidence',
    },
    coverage: {
      eyebrow: 'Corpus intelligence',
      title: 'Parity / Coverage',
      description: 'Manage real .fig corpus imports, manifest support coverage, and independent visual-fidelity evidence.',
      refreshLabel: 'Refresh coverage',
    },
    parity: {
      eyebrow: 'Local engineering operations',
      title: 'Parity Ops',
      description: 'Launch exact Codex missions, monitor live agents, collect proof, and keep maturity publication gated.',
      refreshLabel: 'Sync agent state',
    },
    audit: {
      eyebrow: 'Owner accountability',
      title: 'Audit log',
      description: 'Review every product-owner mutation with its target, note, timestamp, and before/after metadata.',
      refreshLabel: 'Refresh audit',
    },
    security: {
      eyebrow: 'Security operations',
      title: 'Security',
      description: 'Monitor active sessions and authentication controls, then perform explicitly confirmed global actions.',
      refreshLabel: 'Refresh security',
    },
    settings: {
      eyebrow: 'Product configuration',
      title: 'Settings',
      description: 'Manage product defaults, SMS.ir login, and Stripe billing from one owner-only surface.',
      refreshLabel: 'Refresh settings',
    },
  });

  const DIRECTORY_FILTER_LABELS = Object.freeze({
    users: { q: 'Search', status: 'Status' },
    organizations: { q: 'Search', status: 'Status' },
    workspaces: { q: 'Search', status: 'Status', plan: 'Plan', organization_id: 'Organization scope' },
    projects: { q: 'Search', status: 'Status', workspace_id: 'Workspace scope' },
    documents: {
      q: 'Search',
      status: 'Status',
      kind: 'Kind',
      workspace_id: 'Workspace scope',
      project_id: 'Project scope',
      owner_id: 'Owner scope',
    },
    jobs: { q: 'Search', status: 'Status', kind: 'Kind', workspace_id: 'Workspace scope' },
    access: { q: 'Search', kind: 'Kind', status: 'Status', workspace_id: 'Workspace scope' },
    audit: { q: 'Search', action: 'Exact action', target_type: 'Target type' },
  });

  const DIRECTORY_FILTER_DEFAULTS = Object.freeze({
    users: { q: '', status: 'all' },
    organizations: { q: '', status: 'all' },
    workspaces: { q: '', status: 'all', plan: 'all', organization_id: '' },
    projects: { q: '', status: 'all', workspace_id: '' },
    documents: { q: '', status: 'all', kind: 'all', workspace_id: '', project_id: '', owner_id: '' },
    jobs: { q: '', status: 'all', kind: 'all', workspace_id: '' },
    access: { q: '', kind: 'all', status: 'pending', workspace_id: '' },
    audit: { q: '', action: '', target_type: '' },
  });

  const state = {
    session: readSession(),
    sessionStats: null,
    activeView: 'overview',
    maturityDashboard: null,
    coverageDashboard: null,
    parityOpsDashboard: null,
    settingsDashboard: null,
    overview: {
      data: null,
      loaded: false,
      loading: false,
    },
    users: createListState({ q: '', status: 'all' }),
    organizations: createListState({ q: '', status: 'all' }),
    workspaces: createListState({ q: '', status: 'all', plan: 'all', organization_id: '' }),
    projects: createListState({ q: '', status: 'all', workspace_id: '' }),
    documents: createListState({
      q: '',
      status: 'all',
      kind: 'all',
      workspace_id: '',
      project_id: '',
      owner_id: '',
    }),
    jobs: createListState({
      q: '',
      status: 'all',
      kind: 'all',
      workspace_id: '',
    }),
    access: createListState({
      q: '',
      kind: 'all',
      status: 'pending',
      workspace_id: '',
    }),
    audit: createListState({
      q: '',
      action: '',
      target_type: '',
    }),
    security: {
      data: null,
      loaded: false,
      loading: false,
    },
    modal: {
      onSubmit: null,
      submitLabel: '',
      submitting: false,
    },
    searchTimers: new Map(),
  };

  const el = {
    app: document.getElementById('app'),
    sidebar: document.getElementById('adminSidebar'),
    navToggle: document.getElementById('adminNavToggle'),
    navClose: document.getElementById('adminNavClose'),
    navBackdrop: document.getElementById('adminNavBackdrop'),
    status: document.getElementById('statusBanner'),
    refreshButton: document.getElementById('refreshButton'),
    quickActionButton: document.getElementById('quickActionButton'),
    lockButton: document.getElementById('lockButton'),
    navItems: Array.from(document.querySelectorAll('[data-admin-view]')),
    viewPanels: Array.from(document.querySelectorAll('[data-admin-view-panel]')),
    pageEyebrow: document.getElementById('adminPageEyebrow'),
    pageTitle: document.getElementById('adminPageTitle'),
    pageDescription: document.getElementById('adminPageDescription'),
    quickActionShortcut: document.getElementById('adminQuickActionShortcut'),
    sidebarLiveState: document.getElementById('adminSidebarLiveState'),
    overview: document.getElementById('overviewConsole'),
    users: document.getElementById('usersConsole'),
    organizations: document.getElementById('organizationsConsole'),
    workspaces: document.getElementById('workspacesConsole'),
    projects: document.getElementById('projectsConsole'),
    documents: document.getElementById('documentsConsole'),
    jobs: document.getElementById('jobsConsole'),
    access: document.getElementById('accessConsole'),
    audit: document.getElementById('auditConsole'),
    security: document.getElementById('securityConsole'),
    modal: document.getElementById('adminModal'),
    modalForm: document.getElementById('adminModalForm'),
    modalEyebrow: document.getElementById('adminModalEyebrow'),
    modalTitle: document.getElementById('adminModalTitle'),
    modalDescription: document.getElementById('adminModalDescription'),
    modalBody: document.getElementById('adminModalBody'),
    modalFooter: document.getElementById('adminModalFooter'),
    toastRegion: document.getElementById('adminToastRegion'),
  };
  const compactNavigation = window.matchMedia(COMPACT_NAVIGATION_QUERY);

  function createListState(filters) {
    return {
      items: [],
      total: 0,
      limit: PAGE_SIZE,
      offset: 0,
      filters: { ...filters },
      stats: null,
      loaded: false,
      loading: false,
      requestId: 0,
    };
  }

  function readSession() {
    try {
      window.localStorage.removeItem(LEGACY_ADMIN_TOKEN_STORAGE_KEY);
      window.localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
      const raw = window.sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || (typeof parsed.access_token !== 'string' && parsed.cookie !== true)) {
        // A valid HttpOnly cookie may exist after a reload or in a new tab;
        // `/v1/app-admin/session` is the authoritative gate during boot.
        return { cookie: true };
      }
      if (parsed.expires_at && parsed.expires_at <= Date.now()) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function clearSession() {
    state.session = null;
    try {
      window.localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_ADMIN_TOKEN_STORAGE_KEY);
      window.sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    } catch {
      // Storage can be unavailable in private browser modes.
    }
  }

  function redirectToLogin() {
    clearSession();
    const here = window.location.pathname + window.location.search + window.location.hash;
    window.location.replace(`/admin/login/?return=${encodeURIComponent(here)}`);
  }

  function showStage() {
    delete document.documentElement.dataset.adminGate;
    el.app.dataset.state = 'ready';
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttribute(value) {
    return escapeHtml(value).replace(/`/g, '&#96;');
  }

  function icon(name, options = {}) {
    return window.AdminIcons && typeof window.AdminIcons.svg === 'function'
      ? window.AdminIcons.svg(name, options)
      : '';
  }

  function tableAction(label, iconName) {
    return `${icon(iconName, { className: 'admin-table-action-icon' })}<span class="admin-table-action-label">${escapeHtml(label)}</span>`;
  }

  function formatCount(value) {
    const number = Number(value);
    return Number.isFinite(number)
      ? new Intl.NumberFormat().format(number)
      : '—';
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  }

  function relativeTime(value) {
    if (!value) return 'Never';
    const then = new Date(value).getTime();
    if (Number.isNaN(then)) return '—';
    const seconds = Math.round((then - Date.now()) / 1000);
    const absolute = Math.abs(seconds);
    const units = [
      ['year', 31536000],
      ['month', 2592000],
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60],
    ];
    const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    for (const [unit, size] of units) {
      if (absolute >= size) return formatter.format(Math.round(seconds / size), unit);
    }
    return formatter.format(seconds, 'second');
  }

  function describeSessionAgent(value) {
    const agent = String(value || '').trim();
    if (!agent) return { browser: 'Unknown client', platform: 'Unknown platform' };

    const clients = [
      { pattern: /Edg\/([\d.]+)/i, name: 'Edge' },
      { pattern: /OPR\/([\d.]+)/i, name: 'Opera' },
      { pattern: /Chrome\/([\d.]+)/i, name: 'Chrome' },
      { pattern: /Firefox\/([\d.]+)/i, name: 'Firefox' },
      { pattern: /Version\/([\d.]+).*Safari\//i, name: 'Safari' },
      { pattern: /(?:^|\s)node(?:\/|\s|$)([\d.]*)/i, name: 'Node.js' },
    ];
    const client = clients.find(({ pattern }) => pattern.test(agent));
    const clientMatch = client ? agent.match(client.pattern) : null;
    const majorVersion = clientMatch && clientMatch[1]
      ? clientMatch[1].split('.')[0]
      : '';

    let platform = 'Unknown platform';
    const mac = agent.match(/Mac OS X ([\d_]+)/i);
    const ios = agent.match(/(?:iPhone|CPU) OS ([\d_]+)/i);
    const android = agent.match(/Android(?:\s+([^;)]+))?/i);
    if (mac) platform = `macOS ${mac[1].replace(/_/g, '.')}`;
    else if (ios) platform = `iOS ${ios[1].replace(/_/g, '.')}`;
    else if (/Windows NT 10\.0/i.test(agent)) platform = 'Windows';
    else if (/Windows/i.test(agent)) platform = 'Windows';
    else if (android) platform = android[1] ? `Android ${android[1].trim()}` : 'Android';
    else if (/Linux/i.test(agent)) platform = 'Linux';
    else if (client && client.name === 'Node.js') platform = 'Server runtime';

    return {
      browser: client ? `${client.name}${majorVersion ? ` ${majorVersion}` : ''}` : 'Other client',
      platform,
    };
  }

  function formatDuration(startValue, endValue) {
    if (!startValue) return '—';
    const start = new Date(startValue).getTime();
    const end = endValue ? new Date(endValue).getTime() : Date.now();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '—';
    const seconds = Math.max(0, Math.round((end - start) / 1000));
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  }

  function formatByteSize(value) {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) return '—';
    if (bytes < 1024) return `${formatCount(bytes)} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let size = bytes / 1024;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex += 1;
    }
    const precision = size >= 100 ? 0 : size >= 10 ? 1 : 2;
    return `${size.toFixed(precision).replace(/\.0+$|(?<=\.[0-9])0+$/g, '')} ${units[unitIndex]}`;
  }

  function initials(value) {
    return String(value || '?').trim().charAt(0).toUpperCase() || '?';
  }

  function humanize(value) {
    return String(value || '')
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (character) => character.toUpperCase());
  }

  function prettyJson(value) {
    try {
      return JSON.stringify(value == null ? {} : value, null, 2);
    } catch {
      return String(value ?? '');
    }
  }

  function documentUrl(document) {
    const base = document && document.kind === 'board' ? '/board/' : '/design/';
    return `${base}?doc=${encodeURIComponent(document.id)}`;
  }

  function documentThumbnail(document, large = false) {
    const classes = ['admin-document-thumb'];
    if (large) classes.push('admin-document-thumb--large');
    if (document.thumbnail_url) classes.push('has-image');
    return `
      <span class="${classes.join(' ')}">
        ${document.thumbnail_url
          ? `<img src="${escapeAttribute(document.thumbnail_url)}" alt="${large ? `${escapeAttribute(document.name || 'Document')} preview` : ''}" />`
          : escapeHtml(document.kind === 'board' ? 'B' : 'D')}
      </span>
    `;
  }

  function documentNestedContext(document, label) {
    return `
      <button class="admin-document-back" type="button" data-admin-action="return-document-detail" data-id="${escapeAttribute(document.id)}">
        <span aria-hidden="true">${icon('arrow-right')}</span>
        Back to investigation
      </button>
      <section class="admin-document-nested-context">
        ${documentThumbnail(document, true)}
        <div>
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(document.name)}</strong>
          <small>${escapeHtml(document.workspace_name)} · ${escapeHtml(humanize(document.kind))} · ${escapeHtml(document.deleted_at ? 'Trashed' : 'Live')}</small>
        </div>
      </section>
    `;
  }

  function documentStorageReference(label, value, iconName) {
    const attached = Boolean(value);
    return `
      <article class="admin-document-storage-row${attached ? ' is-attached' : ' is-missing'}">
        <span class="admin-document-storage-icon">${icon(iconName)}</span>
        <div>
          <span>${escapeHtml(label)}</span>
          <code title="${escapeAttribute(value || 'Not attached')}">${escapeHtml(value || 'Not attached')}</code>
        </div>
        <span class="admin-document-storage-state">${attached ? 'Attached' : 'Missing'}</span>
        ${attached ? `
          <div class="admin-document-storage-actions">
            <button type="button" data-admin-action="copy-value" data-value="${escapeAttribute(value)}" aria-label="Copy ${escapeAttribute(label)}" title="Copy reference">${icon('copy')}</button>
            <a href="${escapeAttribute(value)}" target="_blank" rel="noopener" aria-label="Open ${escapeAttribute(label)}" title="Open reference">${icon('external-link')}</a>
          </div>
        ` : ''}
      </article>
    `;
  }

  function organizationNestedContext(organization, label) {
    const statusLabel = organization.deleted_at ? 'Deleted' : 'Active';
    return `
      <button class="admin-organization-back" type="button" data-admin-action="return-organization-detail" data-id="${escapeAttribute(organization.id)}">
        <span aria-hidden="true">${icon('arrow-right')}</span>
        Back to investigation
      </button>
      <section class="admin-organization-nested-context">
        <span class="admin-organization-nested-mark" aria-hidden="true">
          ${escapeHtml(initials(organization.name))}
          <i>${icon('building')}</i>
        </span>
        <div>
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(organization.name)}</strong>
          <small>/${escapeHtml(organization.slug)} · ${escapeHtml(statusLabel)} tenant</small>
        </div>
        <dl>
          <div><dt>Members</dt><dd>${escapeHtml(formatCount(organization.member_count))}</dd></div>
          <div><dt>Workspaces</dt><dd>${escapeHtml(formatCount(organization.workspace_count))}</dd></div>
        </dl>
      </section>
    `;
  }

  function workspaceNestedContext(workspace, label) {
    const statusLabel = workspace.deleted_at ? 'Deleted' : 'Active';
    const tenancyLabel = workspace.organization_id ? 'Organization workspace' : 'Independent workspace';
    const documentTotal = Number(workspace.document_count || 0) + Number(workspace.trashed_document_count || 0);
    return `
      <button class="admin-workspace-back" type="button" data-admin-action="return-workspace-detail" data-id="${escapeAttribute(workspace.id)}">
        <span aria-hidden="true">${icon('arrow-right')}</span>
        Back to investigation
      </button>
      <section class="admin-workspace-nested-context">
        <span class="admin-workspace-nested-mark" aria-hidden="true">
          ${escapeHtml(initials(workspace.name))}
          <i>${icon('building')}</i>
        </span>
        <div>
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(workspace.name)}</strong>
          <small>${escapeHtml(tenancyLabel)} · ${escapeHtml(statusLabel)} · ${escapeHtml(humanize(workspace.plan))} plan</small>
        </div>
        <dl>
          <div><dt>Members</dt><dd>${escapeHtml(formatCount(workspace.member_count))}</dd></div>
          <div><dt>Documents</dt><dd>${escapeHtml(formatCount(documentTotal))}</dd></div>
        </dl>
      </section>
    `;
  }

  function jobNestedContext(job, label) {
    const attemptCount = Number(job.attempts || 0);
    return `
      <button class="admin-job-back" type="button" data-admin-action="return-job-detail" data-id="${escapeAttribute(job.id)}">
        <span aria-hidden="true">${icon('arrow-right')}</span>
        Back to investigation
      </button>
      <section class="admin-job-nested-context">
        <span class="admin-job-nested-mark is-${escapeAttribute(job.status)}" aria-hidden="true">
          ${escapeHtml(initials(job.kind))}
          <i>${icon('chart')}</i>
        </span>
        <div>
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(humanize(job.kind))} job</strong>
          <small>${escapeHtml(job.workspace_name)} · ${escapeHtml(humanize(job.status))} pipeline record</small>
        </div>
        <dl>
          <div><dt>Attempts</dt><dd>${escapeHtml(formatCount(attemptCount))}</dd></div>
          <div><dt>Duration</dt><dd>${escapeHtml(formatDuration(job.started_at, job.finished_at))}</dd></div>
        </dl>
      </section>
    `;
  }

  function showStatus(message, tone = '') {
    if (!message) {
      el.status.hidden = true;
      el.status.className = 'admin-status';
      el.status.textContent = '';
      return;
    }
    el.status.hidden = false;
    el.status.className = `admin-status${tone ? ` is-${tone}` : ''}`;
    el.status.textContent = message;
  }

  function setConnectionState(message, tone = 'live') {
    if (!el.sidebarLiveState) return;
    el.sidebarLiveState.className = `admin-sidebar-live is-${tone}`;
    el.sidebarLiveState.innerHTML = `<i aria-hidden="true"></i>${escapeHtml(message)}`;
  }

  function setButtonLabel(button, label) {
    if (!button) return;
    const labelNode = button.querySelector('.admin-button-label');
    if (labelNode) labelNode.textContent = label;
    else button.textContent = label;
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  function setNavigationOpen(open, options = {}) {
    const compact = compactNavigation.matches;
    const nextOpen = compact && Boolean(open);
    el.app.classList.toggle('is-nav-open', nextOpen);
    document.body.classList.toggle('admin-nav-open', nextOpen);
    if (el.navToggle) {
      el.navToggle.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      el.navToggle.setAttribute('aria-label', nextOpen ? 'Close navigation' : 'Open navigation');
    }
    if (el.navBackdrop) {
      el.navBackdrop.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
    }
    if (el.sidebar) {
      el.sidebar.setAttribute('aria-hidden', compact && !nextOpen ? 'true' : 'false');
      el.sidebar.inert = compact && !nextOpen;
    }
    if (nextOpen) {
      window.requestAnimationFrame(() => {
        const activeItem = el.navItems.find((item) => item.classList.contains('is-active'));
        if (activeItem) activeItem.focus();
      });
    } else if (options.restoreFocus && el.navToggle) {
      el.navToggle.focus();
    }
  }

  function syncNavigationMode() {
    setNavigationOpen(false);
  }

  function showToast(message, tone = 'success') {
    if (!message) return;
    Array.from(el.toastRegion.querySelectorAll('.admin-toast')).forEach((existingToast) => {
      if (existingToast.dataset.message === message && existingToast.dataset.tone === tone) {
        existingToast.remove();
      }
    });
    while (el.toastRegion.childElementCount >= 3) {
      el.toastRegion.firstElementChild?.remove();
    }
    const toast = document.createElement('div');
    toast.className = `admin-toast is-${tone}`;
    toast.dataset.message = message;
    toast.dataset.tone = tone;
    const toneIcon = tone === 'error' ? 'alert-circle' : tone === 'warning' ? 'warning' : 'check';
    toast.innerHTML = `
      <span class="admin-toast-mark" aria-hidden="true">${icon(toneIcon)}</span>
      <span>${escapeHtml(message)}</span>
      <button type="button" aria-label="Dismiss notification">${icon('close')}</button>
    `;
    const dismiss = () => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 180);
    };
    toast.querySelector('button').addEventListener('click', dismiss);
    el.toastRegion.appendChild(toast);
    window.setTimeout(dismiss, tone === 'error' ? 7000 : 4500);
  }

  async function apiFetch(path, init = {}) {
    if (!state.session) {
      redirectToLogin();
      throw new Error('Admin session required.');
    }
    const headers = new Headers(init.headers || {});
    if (state.session.access_token) {
      headers.set('X-Figma-Admin-Session', state.session.access_token);
    }
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    let response;
    try {
      response = await fetch(`${FIGMA_API_BASE}${path}`, {
        ...init,
        headers,
        credentials: 'include',
      });
    } catch (error) {
      setConnectionState('Operations API unavailable', 'error');
      throw new Error(error && error.message ? error.message : 'Could not reach the operations API.');
    }
    if (response.status === 401 || response.status === 403) {
      redirectToLogin();
      throw new Error('Admin session expired.');
    }
    return response;
  }

  async function readJson(response) {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return { raw: text };
    }
  }

  async function apiJson(path, init = {}, fallback = 'Admin request failed.') {
    const response = await apiFetch(path, init);
    const payload = await readJson(response);
    if (!response.ok) {
      const message = payload && (payload.message || payload.error || payload.raw);
      throw new Error(message || `${fallback} (${response.status})`);
    }
    setConnectionState('Operations API connected', 'live');
    return payload;
  }

  function loadingPanel(message) {
    return `
      <section class="admin-panel admin-loading-panel" aria-busy="true">
        <span class="admin-spinner" aria-hidden="true"></span>
        <span>${escapeHtml(message)}</span>
      </section>
    `;
  }

  function errorPanel(view, message) {
    return `
      <section class="admin-panel admin-error-panel">
        <span class="admin-error-mark" aria-hidden="true">${icon('alert-circle')}</span>
        <div>
          <strong>Could not load ${escapeHtml(VIEW_META[view].title.toLowerCase())}</strong>
          <p>${escapeHtml(message)}</p>
        </div>
        <button class="admin-button admin-button--secondary" type="button" data-admin-action="retry-view" data-view="${escapeAttribute(view)}">
          Retry
        </button>
      </section>
    `;
  }

  function metricCard(label, value, note, tone = '', action = '') {
    const tagName = action ? 'button' : 'article';
    const interactive = action
      ? ` type="button" data-admin-action="${escapeAttribute(action)}" aria-label="${escapeAttribute(`${label}: ${formatCount(value)}. ${note}. Open details.`)}"`
      : '';
    return `
      <${tagName} class="admin-metric-card${tone ? ` is-${escapeAttribute(tone)}` : ''}${action ? ' is-actionable' : ''}"${interactive}>
        <span>${escapeHtml(label)}</span>
        <strong>${escapeHtml(formatCount(value))}</strong>
        <small>${escapeHtml(note)}</small>
        ${action ? `<span class="admin-metric-card-link" aria-hidden="true">${icon('arrow-right')}</span>` : ''}
      </${tagName}>
    `;
  }

  function overviewMetricCard({ label, value, note, iconName, tone = '', action = '', featured = false }) {
    const tagName = action ? 'button' : 'article';
    const interactive = action
      ? ` type="button" data-admin-action="${escapeAttribute(action)}" aria-label="${escapeAttribute(`${label}: ${formatCount(value)}. ${note}. Open details.`)}"`
      : '';
    return `
      <${tagName} class="admin-overview-metric${tone ? ` is-${escapeAttribute(tone)}` : ''}${action ? ' is-actionable' : ''}${featured ? ' is-featured' : ''}"${interactive}>
        <span class="admin-overview-metric-icon" aria-hidden="true">${icon(iconName)}</span>
        <span class="admin-overview-metric-label">${escapeHtml(label)}</span>
        <strong>${escapeHtml(formatCount(value))}</strong>
        <small>${escapeHtml(note)}</small>
        ${action ? `<span class="admin-overview-metric-link" aria-hidden="true">${icon('arrow-right')}</span>` : ''}
      </${tagName}>
    `;
  }

  function overviewLoadingPanel() {
    return `
      <div class="admin-overview-loading" aria-busy="true" aria-label="Loading product operations">
        <section class="admin-overview-loading-status">
          <span></span><span></span><span></span><span></span>
        </section>
        <section class="admin-overview-loading-grid">
          ${Array.from({ length: 6 }, () => '<span></span>').join('')}
        </section>
        <section class="admin-overview-loading-panels"><span></span><span></span></section>
        <span class="admin-sr-only">Loading product operations…</span>
      </div>
    `;
  }

  function overviewErrorPanel(message) {
    return `
      <section class="admin-panel admin-error-panel admin-overview-error">
        <span class="admin-error-mark" aria-hidden="true">${icon('alert-circle')}</span>
        <div>
          <p class="admin-eyebrow">Overview unavailable</p>
          <strong>The command center could not connect</strong>
          <p>${escapeHtml(message)}</p>
          <small>No actions were performed. Retry to request a fresh operational snapshot.</small>
        </div>
        <button class="admin-button admin-button--secondary" type="button" data-admin-action="retry-view" data-view="overview">
          ${icon('target')}<span>Retry overview</span>
        </button>
      </section>
    `;
  }

  function badge(label, tone = 'view') {
    return `<span class="admin-badge admin-badge--${escapeAttribute(tone)}">${escapeHtml(label)}</span>`;
  }

  function statusTone(status) {
    const normalized = String(status || '').toLowerCase();
    if (['active', 'live', 'completed', 'configured', 'enabled', 'accepted', 'approved'].includes(normalized)) return 'online';
    if (['disabled', 'deleted', 'trashed', 'failed', 'not configured', 'denied', 'cancelled', 'expired'].includes(normalized)) return 'danger';
    if (['in_progress', 'warning', 'queued', 'pending', 'archived'].includes(normalized)) return 'warning';
    return 'view';
  }

  function listPagination(view, list) {
    const start = list.total ? list.offset + 1 : 0;
    const end = Math.min(list.offset + list.items.length, list.total);
    const previousDisabled = list.offset <= 0;
    const nextDisabled = list.offset + list.limit >= list.total;
    const pageNumber = list.total ? Math.floor(list.offset / list.limit) + 1 : 0;
    const pageCount = list.total ? Math.ceil(list.total / list.limit) : 0;
    return `
      <footer class="admin-pagination">
        <div class="admin-pagination-summary">
          <span aria-hidden="true"></span>
          <div><strong>${escapeHtml(`${formatCount(start)}–${formatCount(end)} of ${formatCount(list.total)}`)}</strong><small>${escapeHtml(`Page ${formatCount(pageNumber)} of ${formatCount(pageCount)}`)}</small></div>
        </div>
        <nav aria-label="${escapeAttribute(`${VIEW_META[view] ? VIEW_META[view].title : humanize(view)} pagination`)}">
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="page-list" data-view="${escapeAttribute(view)}" data-direction="-1" ${previousDisabled ? 'disabled' : ''}>
            ${icon('arrow-right')}<span>Previous</span>
          </button>
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="page-list" data-view="${escapeAttribute(view)}" data-direction="1" ${nextDisabled ? 'disabled' : ''}>
            <span>Next</span>${icon('arrow-right')}
          </button>
        </nav>
      </footer>
    `;
  }

  function activeDirectoryFilters(view, filters) {
    const labels = DIRECTORY_FILTER_LABELS[view] || {};
    return Object.entries(labels).flatMap(([key, label]) => {
      const value = String(filters && filters[key] != null ? filters[key] : '').trim();
      if (!value || value === 'all') return [];
      return [{ key, label, value }];
    });
  }

  function resettableDirectoryFilters(view, filters) {
    const defaults = DIRECTORY_FILTER_DEFAULTS[view] || {};
    return Object.keys(defaults).filter((key) => String(filters && filters[key] != null ? filters[key] : '') !== String(defaults[key]));
  }

  function directoryFilterValue(filter) {
    if (filter.key === 'q') return `“${filter.value}”`;
    if (filter.key.endsWith('_id')) {
      return filter.value.length > 18 ? `${filter.value.slice(0, 8)}…${filter.value.slice(-6)}` : filter.value;
    }
    return humanize(filter.value);
  }

  function directorySearchControl(view, list, label, placeholder) {
    const value = String(list.filters.q || '');
    const inputId = `admin-${view}-search`;
    return `
      <div class="admin-search admin-filter-grow admin-directory-search">
        <label for="${escapeAttribute(inputId)}">${escapeHtml(label)}</label>
        <div class="admin-directory-search-control">
          <span aria-hidden="true">${icon('search')}</span>
          <input
            id="${escapeAttribute(inputId)}"
            class="admin-input"
            type="search"
            value="${escapeAttribute(value)}"
            placeholder="${escapeAttribute(placeholder)}"
            autocomplete="off"
            spellcheck="false"
            data-admin-filter
            data-view="${escapeAttribute(view)}"
            data-key="q"
          />
          ${value ? `
            <button class="admin-directory-search-clear" type="button" data-admin-action="clear-list-filter" data-view="${escapeAttribute(view)}" data-key="q" aria-label="Clear ${escapeAttribute(label.toLowerCase())}">${icon('close')}</button>
          ` : ''}
        </div>
      </div>
    `;
  }

  function directoryResetButton(view, list) {
    const resettableCount = resettableDirectoryFilters(view, list.filters).length;
    return `
      <button class="admin-button admin-button--ghost admin-filter-reset admin-directory-filter-reset" type="button" data-admin-action="reset-filters" data-view="${escapeAttribute(view)}" ${resettableCount ? '' : 'disabled'}>
        ${icon('close')}<span>Reset</span>${resettableCount ? `<em>${escapeHtml(formatCount(resettableCount))}</em>` : ''}
      </button>
    `;
  }

  function directoryFilterStatus(view, list, noun) {
    const activeFilters = activeDirectoryFilters(view, list.filters);
    const pageStart = list.items.length ? list.offset + 1 : 0;
    const pageEnd = list.items.length ? Math.min(list.offset + list.items.length, list.total) : 0;
    return `
      <div class="admin-directory-filter-status" data-active-filter-count="${escapeAttribute(activeFilters.length)}">
        <div class="admin-directory-result-summary">
          <span aria-hidden="true">${icon('target')}</span>
          <div>
            <strong>${escapeHtml(`${formatCount(list.total)} matching ${noun}`)}</strong>
            <small>${escapeHtml(`${formatCount(pageStart)}–${formatCount(pageEnd)} visible on this page`)}</small>
          </div>
        </div>
        <div class="admin-directory-filter-chips" aria-label="Active filters">
          ${activeFilters.length ? activeFilters.map((filter) => `
            <button type="button" data-admin-action="clear-list-filter" data-view="${escapeAttribute(view)}" data-key="${escapeAttribute(filter.key)}" title="Remove ${escapeAttribute(filter.label)} filter: ${escapeAttribute(filter.value)}">
              <span>${escapeHtml(filter.label)}</span><strong>${escapeHtml(directoryFilterValue(filter))}</strong>${icon('close')}
            </button>
          `).join('') : `<span class="admin-directory-filter-clear-state">${icon('check')} All records in scope</span>`}
        </div>
      </div>
    `;
  }

  function emptyTable(view, columns, list, noun, detail) {
    const filtered = activeDirectoryFilters(view, list.filters).length > 0;
    return `
      <tr class="admin-directory-empty-row">
        <td colspan="${columns}">
          <div class="admin-directory-empty-state">
            <span aria-hidden="true">${icon(filtered ? 'search' : 'folder')}</span>
            <div>
              <strong>${escapeHtml(filtered ? `No matching ${noun}` : `No ${noun} yet`)}</strong>
              <p>${escapeHtml(filtered ? 'Remove one or more filters to broaden this result set.' : detail)}</p>
            </div>
            ${filtered ? `<button class="admin-button admin-button--secondary" type="button" data-admin-action="reset-filters" data-view="${escapeAttribute(view)}">Clear filters</button>` : ''}
          </div>
        </td>
      </tr>
    `;
  }

  function activityMarkup(entry, compact = false) {
    const target = entry.target_label || entry.target_id || humanize(entry.target_type);
    return `
      <article class="admin-activity-row${compact ? ' is-compact' : ''}">
        <span class="admin-activity-icon" aria-hidden="true">${escapeHtml(initials(entry.action))}</span>
        <div>
          <strong>${escapeHtml(humanize(entry.action))}</strong>
          <p>${escapeHtml(target || 'System operation')}</p>
          ${entry.note ? `<small>${escapeHtml(entry.note)}</small>` : ''}
        </div>
        <time datetime="${escapeAttribute(entry.created_at || '')}">${escapeHtml(relativeTime(entry.created_at))}</time>
        ${entry.target_id ? `
          <button
            class="admin-icon-button"
            type="button"
            data-admin-action="open-audit-target"
            data-target-type="${escapeAttribute(entry.target_type)}"
            data-target-id="${escapeAttribute(entry.target_id)}"
            aria-label="Open target"
          >${icon('arrow-right')}</button>
        ` : ''}
      </article>
    `;
  }

  function renderOverview() {
    const payload = state.overview.data;
    if (!payload) {
      el.overview.innerHTML = overviewLoadingPanel();
      return;
    }
    const stats = payload.stats || {};
    const security = payload.security || {};
    const issues = [];
    if (Number(stats.failed_jobs_24h) > 0) {
      issues.push({
        tone: 'danger',
        title: `${formatCount(stats.failed_jobs_24h)} failed job${Number(stats.failed_jobs_24h) === 1 ? '' : 's'} in 24 hours`,
        detail: 'Inspect terminal errors and remove stale records only after investigation.',
        action: 'review-failed-jobs',
        label: 'Review failures',
      });
    }
    if (Number(stats.disabled_users) > 0) {
      issues.push({
        tone: 'warning',
        title: `${formatCount(stats.disabled_users)} disabled account${Number(stats.disabled_users) === 1 ? '' : 's'}`,
        detail: 'Review disabled reasons and restore access only when the account is cleared.',
        action: 'review-disabled-users',
        label: 'Review accounts',
      });
    }
    if (Number(stats.trashed_documents) > 0) {
      issues.push({
        tone: 'neutral',
        title: `${formatCount(stats.trashed_documents)} trashed document${Number(stats.trashed_documents) === 1 ? '' : 's'}`,
        detail: 'The owner console can restore content across every workspace.',
        action: 'review-trashed-documents',
        label: 'Review trash',
      });
    }
    if (Number(stats.pending_workspace_invites) > 0 || Number(stats.pending_seat_requests) > 0) {
      const pending = Number(stats.pending_workspace_invites || 0) + Number(stats.pending_seat_requests || 0);
      issues.push({
        tone: 'warning',
        title: `${formatCount(pending)} pending access decision${pending === 1 ? '' : 's'}`,
        detail: `${formatCount(stats.pending_workspace_invites)} workspace invites · ${formatCount(stats.pending_seat_requests)} seat requests.`,
        action: 'review-pending-access',
        label: 'Review access',
      });
    }
    if (Number(stats.expired_access_requests) > 0) {
      issues.push({
        tone: 'neutral',
        title: `${formatCount(stats.expired_access_requests)} expired access record${Number(stats.expired_access_requests) === 1 ? '' : 's'}`,
        detail: 'Review stale invites and requests before investigating repeated access problems.',
        action: 'review-expired-access',
        label: 'Inspect history',
      });
    }
    if (!security.telegram_configured) {
      issues.push({
        tone: 'danger',
        title: 'Telegram delivery is not configured',
        detail: 'Owner login and delivery tests require a private bot chat.',
        action: 'open-security',
        label: 'Open security',
      });
    }

    const urgentIssueCount = issues.filter((issue) => issue.tone === 'danger' || issue.tone === 'warning').length;
    const pendingAccess = Number(stats.pending_workspace_invites || 0) + Number(stats.pending_seat_requests || 0);
    const postureLabel = urgentIssueCount
      ? `${formatCount(urgentIssueCount)} priority signal${urgentIssueCount === 1 ? '' : 's'}`
      : issues.length
        ? `${formatCount(issues.length)} follow-up item${issues.length === 1 ? '' : 's'}`
        : 'All signals clear';
    const postureTone = urgentIssueCount ? 'warning' : issues.length ? 'neutral' : 'success';

    el.overview.innerHTML = `
      <section class="admin-overview-status-strip is-${escapeAttribute(postureTone)}" data-overview-surface="status" aria-label="Current operational posture">
        <div class="admin-overview-status-primary">
          <span class="admin-overview-status-mark" aria-hidden="true">${icon('target')}<i></i></span>
          <div>
            <span class="admin-overview-status-live"><i aria-hidden="true"></i>Owner operations online</span>
            <strong>${escapeHtml(postureLabel)}</strong>
            <small>${escapeHtml(formatCount(issues.length))} item${issues.length === 1 ? '' : 's'} in the owner follow-up queue</small>
          </div>
        </div>
        <dl class="admin-overview-status-meta">
          <div>
            <span aria-hidden="true">${icon('target')}</span>
            <div><dt>Snapshot</dt><dd title="${escapeAttribute(formatDate(payload.generated_at))}">${escapeHtml(relativeTime(payload.generated_at))}</dd></div>
          </div>
          <div>
            <span aria-hidden="true">${icon('shield')}</span>
            <div><dt>Admin sessions</dt><dd>${escapeHtml(formatCount(security.active_admin_sessions))} active</dd></div>
          </div>
          <div class="${security.telegram_configured ? 'is-ready' : 'is-missing'}">
            <span aria-hidden="true">${icon('telegram')}</span>
            <div><dt>Delivery</dt><dd>${escapeHtml(security.telegram_configured ? 'Ready' : 'Setup required')}</dd></div>
          </div>
        </dl>
      </section>

      <section class="admin-overview-metrics" aria-labelledby="overviewPulseTitle" data-overview-surface="metrics">
        <header class="admin-overview-section-heading">
          <div>
            <p class="admin-eyebrow">Live system map</p>
            <h2 id="overviewPulseTitle">Platform pulse</h2>
            <p>Product scale on the left, operational signals on the right.</p>
          </div>
          <span class="admin-overview-snapshot">${icon('target')} Updated ${escapeHtml(relativeTime(payload.generated_at))}</span>
        </header>
        <div class="admin-overview-metric-layout">
          <section class="admin-overview-metric-cluster admin-overview-metric-cluster--footprint" aria-labelledby="overviewFootprintTitle">
            <header><span aria-hidden="true">${icon('command')}</span><div><strong id="overviewFootprintTitle">Product footprint</strong><small>Active product resources</small></div></header>
            <div class="admin-metric-grid admin-metric-grid--overview admin-overview-footprint-grid">
              ${overviewMetricCard({ label: 'Application users', value: stats.total_users, note: `${formatCount(stats.online_24h_users)} seen in 24h`, iconName: 'user', action: 'open-users', featured: true })}
              ${overviewMetricCard({ label: 'Active workspaces', value: stats.active_workspaces, note: `${formatCount(stats.deleted_workspaces)} soft-deleted`, iconName: 'command', action: 'open-workspaces', featured: true })}
              ${overviewMetricCard({ label: 'Live documents', value: stats.live_documents, note: `${formatCount(stats.design_documents)} design · ${formatCount(stats.board_documents)} board`, iconName: 'document', action: 'open-documents', featured: true })}
              ${overviewMetricCard({ label: 'Organizations', value: stats.active_organizations, note: `${formatCount(stats.deleted_organizations)} soft-deleted`, iconName: 'building', action: 'open-organizations' })}
              ${overviewMetricCard({ label: 'Active projects', value: stats.active_projects, note: `${formatCount(stats.archived_projects)} archived · ${formatCount(stats.deleted_projects)} deleted`, iconName: 'folder', action: 'open-projects' })}
            </div>
          </section>
          <section class="admin-overview-metric-cluster admin-overview-metric-cluster--operations" aria-labelledby="overviewOperationsTitle">
            <header><span aria-hidden="true">${icon('target')}</span><div><strong id="overviewOperationsTitle">Operational signals</strong><small>Queues and risk requiring awareness</small></div></header>
            <div class="admin-metric-grid admin-metric-grid--overview admin-overview-operations-grid">
              ${overviewMetricCard({ label: 'Pending access', value: pendingAccess, note: `${formatCount(stats.pending_workspace_invites)} invites · ${formatCount(stats.pending_seat_requests)} seats`, iconName: 'access', tone: pendingAccess ? 'warning' : 'success', action: 'review-pending-access' })}
              ${overviewMetricCard({ label: 'Jobs in progress', value: stats.in_progress_jobs, note: `${formatCount(stats.total_jobs)} total records`, iconName: 'sessions', tone: Number(stats.in_progress_jobs) ? 'warning' : 'success', action: 'open-jobs' })}
              ${overviewMetricCard({ label: 'Failed in 24h', value: stats.failed_jobs_24h, note: `${formatCount(stats.failed_jobs)} failed overall`, iconName: 'warning', tone: Number(stats.failed_jobs_24h) ? 'danger' : 'success', action: 'review-failed-jobs' })}
              ${overviewMetricCard({ label: 'Trashed documents', value: stats.trashed_documents, note: `${formatCount(stats.total_documents)} total documents`, iconName: 'trash', tone: Number(stats.trashed_documents) ? 'warning' : 'success', action: 'review-trashed-documents' })}
            </div>
          </section>
        </div>
      </section>

      <div class="admin-console-columns admin-overview-workbench" data-overview-surface="workbench">
        <section class="admin-panel admin-overview-panel admin-attention-panel">
          <header class="admin-panel-header">
            <div class="admin-overview-panel-title">
              <span aria-hidden="true">${icon('warning')}</span>
              <div>
              <p class="admin-eyebrow">Attention queue</p>
              <h2>Operational follow-up</h2>
              <p class="admin-panel-description">Signals that can be acted on from this console right now.</p>
              </div>
            </div>
            <span class="admin-count-pill">${escapeHtml(formatCount(issues.length))} open</span>
          </header>
          <div class="admin-attention-list">
            ${issues.length ? issues.map((issue, index) => `
              <article class="admin-attention-row is-${escapeAttribute(issue.tone)}">
                <span class="admin-attention-index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
                <span class="admin-attention-icon" aria-hidden="true">${icon(issue.tone === 'danger' ? 'alert-circle' : issue.tone === 'warning' ? 'warning' : 'info')}</span>
                <div class="admin-attention-copy">
                  <small>${escapeHtml(issue.tone === 'danger' ? 'High priority' : issue.tone === 'warning' ? 'Needs review' : 'Housekeeping')}</small>
                  <strong>${escapeHtml(issue.title)}</strong>
                  <p>${escapeHtml(issue.detail)}</p>
                </div>
                <button class="admin-button admin-button--secondary admin-attention-action" type="button" data-admin-action="${escapeAttribute(issue.action)}"><span>${escapeHtml(issue.label)}</span>${icon('arrow-right')}</button>
              </article>
            `).join('') : `
              <div class="admin-empty-state admin-overview-clear-state">
                <span aria-hidden="true">${icon('check')}</span>
                <strong>No immediate operational alerts</strong>
                <p>Failed jobs, disabled accounts, access queues, trash, and Telegram configuration are all clear.</p>
              </div>
            `}
          </div>
        </section>

        <section class="admin-panel admin-overview-panel admin-security-posture-panel">
          <header class="admin-panel-header">
            <div class="admin-overview-panel-title">
              <span aria-hidden="true">${icon('shield')}</span>
              <div>
              <p class="admin-eyebrow">Security snapshot</p>
              <h2>Authentication posture</h2>
              <p class="admin-panel-description">Live session and enrollment counts from Postgres and Redis.</p>
              </div>
            </div>
          </header>
          <div class="admin-security-posture-hero">
            <span aria-hidden="true">${icon(security.telegram_configured ? 'shield' : 'warning')}</span>
            <div><small>Owner authentication</small><strong>${escapeHtml(security.telegram_configured ? 'Delivery channel ready' : 'Delivery setup required')}</strong><p>${escapeHtml(formatCount(security.active_user_sessions))} user sessions · ${escapeHtml(formatCount(security.active_admin_sessions))} admin sessions</p></div>
            ${badge(security.telegram_configured ? 'Protected' : 'Review', security.telegram_configured ? 'online' : 'warning')}
          </div>
          <div class="admin-security-summary-grid">
            <div><span class="admin-security-summary-icon">${icon('sessions')}</span><span>User sessions</span><strong>${escapeHtml(formatCount(security.active_user_sessions))}</strong></div>
            <div><span class="admin-security-summary-icon">${icon('shield')}</span><span>Admin sessions</span><strong>${escapeHtml(formatCount(security.active_admin_sessions))}</strong></div>
            <div><span class="admin-security-summary-icon">${icon('target')}</span><span>Rate-limit keys</span><strong>${escapeHtml(formatCount(security.rate_limit_keys))}</strong></div>
            <div><span class="admin-security-summary-icon">${icon('key')}</span><span>TOTP users</span><strong>${escapeHtml(formatCount(security.users_with_totp))}</strong></div>
            <div><span class="admin-security-summary-icon">${icon('user')}</span><span>Verified phones</span><strong>${escapeHtml(formatCount(security.users_with_verified_phone))}</strong></div>
            <div class="${security.telegram_configured ? 'is-ready' : 'is-missing'}"><span class="admin-security-summary-icon">${icon('telegram')}</span><span>Delivery</span><strong>${escapeHtml(security.telegram_configured ? 'Ready' : 'Missing')}</strong></div>
          </div>
          <button class="admin-security-manage-link" type="button" data-admin-action="open-security"><span>Open authentication controls</span>${icon('arrow-right')}</button>
        </section>

        <section class="admin-panel admin-overview-panel admin-overview-activity-panel" data-overview-surface="activity">
        <header class="admin-panel-header">
          <div class="admin-overview-panel-title">
            <span aria-hidden="true">${icon('chart')}</span>
            <div>
            <p class="admin-eyebrow">Recent owner actions</p>
            <h2>Audit activity</h2>
            <p class="admin-panel-description">The latest mutations performed through the product-owner boundary.</p>
            </div>
          </div>
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="open-audit"><span>View full log</span>${icon('arrow-right')}</button>
        </header>
        <div class="admin-activity-list">
          ${(payload.recent_activity || []).length
            ? payload.recent_activity.map((entry) => activityMarkup(entry)).join('')
            : `<div class="admin-empty-state admin-overview-audit-empty"><span aria-hidden="true">${icon('chart')}</span><strong>No owner actions recorded yet</strong><p>The audit trail will appear here as soon as a product-owner mutation is performed.</p><button class="admin-button admin-button--secondary" type="button" data-admin-action="open-audit">Open audit log</button></div>`}
        </div>
        </section>
      </div>
    `;
  }

  function renderUsers() {
    const list = state.users;
    const stats = list.stats || state.sessionStats || {};
    const rows = list.items.map((user) => {
      const disabled = Boolean(user.disabled_at);
      return `
        <tr class="admin-directory-row${disabled ? ' is-muted-row' : ''}" data-directory-state="${disabled ? 'disabled' : 'active'}">
          <td data-label="User">
            <button class="admin-entity-button" type="button" data-admin-action="open-user-detail" data-id="${escapeAttribute(user.id)}">
              <span class="admin-avatar">${escapeHtml(initials(user.display_name || user.email))}</span>
              <span>
                <strong>${escapeHtml(user.display_name || 'Unnamed user')}</strong>
                <small>${escapeHtml(user.email)}</small>
                <code>${escapeHtml(user.id)}</code>
              </span>
            </button>
          </td>
          <td data-label="Status">
            ${badge(disabled ? 'Disabled' : 'Active', disabled ? 'danger' : 'online')}
            ${user.disabled_reason ? `<small class="admin-cell-note">${escapeHtml(user.disabled_reason)}</small>` : ''}
          </td>
          <td data-label="Activity">
            <strong>${escapeHtml(relativeTime(user.last_seen_at))}</strong>
            <small>Created ${escapeHtml(formatDate(user.created_at))}</small>
          </td>
          <td data-label="Footprint">
            <strong>${escapeHtml(formatCount(user.workspace_count))} workspace${Number(user.workspace_count) === 1 ? '' : 's'}</strong>
            <small>${escapeHtml(formatCount(user.document_count))} live document${Number(user.document_count) === 1 ? '' : 's'}</small>
          </td>
          <td data-label="Security">
            <strong>${escapeHtml(user.role || 'No role label')}</strong>
            <small>${user.totp_enabled_at ? 'TOTP enabled' : 'TOTP not enabled'} · ${user.phone_verified_at ? 'phone verified' : 'phone unverified'}</small>
          </td>
          <td class="admin-table-actions" data-label="Actions">
            <div class="admin-row-actions">
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="open-user-detail" data-id="${escapeAttribute(user.id)}">${tableAction('Details', 'eye')}</button>
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="edit-user" data-id="${escapeAttribute(user.id)}">${tableAction('Edit', 'edit')}</button>
              ${disabled
                ? `<button class="admin-button admin-button--primary admin-button--small" type="button" data-admin-action="enable-user" data-id="${escapeAttribute(user.id)}">${tableAction('Enable', 'check')}</button>`
                : `<button class="admin-button admin-button--danger admin-button--small" type="button" data-admin-action="disable-user" data-id="${escapeAttribute(user.id)}">${tableAction('Disable', 'user-disabled')}</button>`}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    el.users.innerHTML = `
      <section class="admin-metric-grid admin-metric-grid--four">
        ${metricCard('Total users', stats.total_users, 'All product accounts')}
        ${metricCard('Active users', stats.active_users, 'Not globally disabled', 'success')}
        ${metricCard('Disabled users', stats.disabled_users, 'Blocked across the product', Number(stats.disabled_users) ? 'danger' : '')}
        ${metricCard('Seen in 24h', stats.online_24h_users, 'Recent API activity')}
      </section>
      <section class="admin-panel admin-directory-panel admin-directory-panel--users">
        <header class="admin-panel-header admin-directory-panel-header">
          <div>
            <p class="admin-eyebrow">Identity directory</p>
            <h2>All application users</h2>
            <p class="admin-panel-description">Account changes here apply globally and do not depend on workspace membership.</p>
          </div>
          <span class="admin-count-pill">${escapeHtml(`${formatCount(list.total)} matching`)}</span>
        </header>
        <div class="admin-filter-bar admin-directory-filter-bar">
          ${directorySearchControl('users', list, 'Search users', 'Name, email, or UUID…')}
          <label class="admin-filter-field">
            <span>Status</span>
            <select class="admin-select" data-admin-filter data-view="users" data-key="status">
              <option value="all" ${list.filters.status === 'all' ? 'selected' : ''}>All users</option>
              <option value="active" ${list.filters.status === 'active' ? 'selected' : ''}>Active only</option>
              <option value="disabled" ${list.filters.status === 'disabled' ? 'selected' : ''}>Disabled only</option>
            </select>
          </label>
          ${directoryResetButton('users', list)}
          ${directoryFilterStatus('users', list, 'users')}
        </div>
        <div class="admin-table-shell admin-directory-table-shell">
          <table class="admin-table admin-directory-table admin-directory-table--users">
            <thead>
              <tr>
                <th>User</th>
                <th>Status</th>
                <th>Activity</th>
                <th>Footprint</th>
                <th>Security</th>
                <th class="admin-table-actions">Actions</th>
              </tr>
            </thead>
            <tbody>${rows || emptyTable('users', 6, list, 'users', 'Application accounts will appear here when they are created.')}</tbody>
          </table>
        </div>
        ${listPagination('users', list)}
      </section>
    `;
  }

  function renderOrganizations() {
    const list = state.organizations;
    const rows = list.items.map((organization) => {
      const deleted = Boolean(organization.deleted_at);
      return `
        <tr class="admin-directory-row${deleted ? ' is-muted-row' : ''}" data-directory-state="${deleted ? 'deleted' : 'active'}">
          <td data-label="Organization">
            <button class="admin-entity-button" type="button" data-admin-action="open-organization-detail" data-id="${escapeAttribute(organization.id)}">
              <span class="admin-avatar admin-avatar--organization">${escapeHtml(initials(organization.name))}</span>
              <span>
                <strong>${escapeHtml(organization.name)}</strong>
                <small>/${escapeHtml(organization.slug)}</small>
                <code>${escapeHtml(organization.id)}</code>
              </span>
            </button>
          </td>
          <td data-label="Owner">
            <button class="admin-text-button" type="button" data-admin-action="organization-owner" data-id="${escapeAttribute(organization.owner_user_id)}">${escapeHtml(organization.owner_display_name)}</button>
            <small>${escapeHtml(organization.owner_email)}</small>
          </td>
          <td data-label="Membership">
            <strong>${escapeHtml(formatCount(organization.member_count))} members</strong>
            <small>${escapeHtml(formatCount(organization.admin_count))} owner/admin roles</small>
          </td>
          <td data-label="Footprint">
            <strong>${escapeHtml(formatCount(organization.workspace_count))} workspaces</strong>
            <small>${escapeHtml(formatCount(organization.project_count))} projects · ${escapeHtml(formatCount(organization.document_count))} documents</small>
          </td>
          <td data-label="Status">
            ${badge(deleted ? 'Deleted' : 'Active', deleted ? 'danger' : 'online')}
            <small>${escapeHtml(deleted ? `Deleted ${formatDate(organization.deleted_at)}` : `Updated ${relativeTime(organization.updated_at)}`)}</small>
          </td>
          <td class="admin-table-actions" data-label="Actions">
            <div class="admin-row-actions">
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="organization-workspaces" data-id="${escapeAttribute(organization.id)}">${tableAction('Workspaces', 'building')}</button>
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="edit-organization" data-id="${escapeAttribute(organization.id)}">${tableAction('Edit', 'edit')}</button>
              ${deleted
                ? `<button class="admin-button admin-button--primary admin-button--small" type="button" data-admin-action="restore-organization" data-id="${escapeAttribute(organization.id)}">${tableAction('Restore', 'check')}</button>`
                : `<button class="admin-button admin-button--danger admin-button--small" type="button" data-admin-action="delete-organization" data-id="${escapeAttribute(organization.id)}">${tableAction('Delete', 'trash')}</button>`}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    el.organizations.innerHTML = `
      <section class="admin-panel admin-directory-panel admin-directory-panel--organizations">
        <header class="admin-panel-header admin-directory-panel-header">
          <div>
            <p class="admin-eyebrow">Global organization directory</p>
            <h2>Organizations and their tenant footprint</h2>
            <p class="admin-panel-description">Organization lifecycle is reversible. Workspaces stay attached while an organization is soft-deleted.</p>
          </div>
          <span class="admin-count-pill">${escapeHtml(`${formatCount(list.total)} matching`)}</span>
        </header>
        <div class="admin-filter-bar admin-filter-bar--compact admin-directory-filter-bar">
          ${directorySearchControl('organizations', list, 'Search organizations', 'Name, slug, owner email, or UUID…')}
          <label class="admin-filter-field">
            <span>Status</span>
            <select class="admin-select" data-admin-filter data-view="organizations" data-key="status">
              <option value="all" ${list.filters.status === 'all' ? 'selected' : ''}>All states</option>
              <option value="active" ${list.filters.status === 'active' ? 'selected' : ''}>Active</option>
              <option value="deleted" ${list.filters.status === 'deleted' ? 'selected' : ''}>Deleted</option>
            </select>
          </label>
          ${directoryResetButton('organizations', list)}
          ${directoryFilterStatus('organizations', list, 'organizations')}
        </div>
        <div class="admin-table-shell admin-directory-table-shell">
          <table class="admin-table admin-table--wide admin-directory-table admin-directory-table--organizations">
            <thead>
              <tr>
                <th>Organization</th>
                <th>Owner</th>
                <th>Membership</th>
                <th>Footprint</th>
                <th>Status</th>
                <th class="admin-table-actions">Actions</th>
              </tr>
            </thead>
            <tbody>${rows || emptyTable('organizations', 6, list, 'organizations', 'Tenant organizations will appear here when they are created.')}</tbody>
          </table>
        </div>
        ${listPagination('organizations', list)}
      </section>
    `;
  }

  function renderWorkspaces() {
    const list = state.workspaces;
    const rows = list.items.map((workspace) => {
      const deleted = Boolean(workspace.deleted_at);
      return `
        <tr class="admin-directory-row${deleted ? ' is-muted-row' : ''}" data-directory-state="${deleted ? 'deleted' : 'active'}">
          <td data-label="Workspace">
            <button class="admin-entity-button" type="button" data-admin-action="open-workspace-detail" data-id="${escapeAttribute(workspace.id)}">
              <span class="admin-avatar admin-avatar--workspace">${escapeHtml(initials(workspace.name))}</span>
              <span>
                <strong>${escapeHtml(workspace.name)}</strong>
                <small>${escapeHtml(workspace.organization_id ? `Organization ${workspace.organization_id}` : 'Independent workspace')}</small>
                <code>${escapeHtml(workspace.id)}</code>
              </span>
            </button>
          </td>
          <td data-label="Plan">${badge(workspace.plan || 'free', 'view')}</td>
          <td data-label="Membership">
            <strong>${escapeHtml(formatCount(workspace.member_count))} members</strong>
            <small>${escapeHtml(formatCount(workspace.owner_count))} owner${Number(workspace.owner_count) === 1 ? '' : 's'}</small>
          </td>
          <td data-label="Content">
            <strong>${escapeHtml(formatCount(workspace.document_count))} live documents</strong>
            <small>${escapeHtml(formatCount(workspace.project_count))} projects · ${escapeHtml(formatCount(workspace.trashed_document_count))} trashed</small>
          </td>
          <td data-label="Status">
            ${badge(deleted ? 'Deleted' : 'Active', deleted ? 'danger' : 'online')}
            <small>${escapeHtml(deleted ? `Deleted ${formatDate(workspace.deleted_at)}` : `Updated ${relativeTime(workspace.updated_at)}`)}</small>
          </td>
          <td class="admin-table-actions" data-label="Actions">
            <div class="admin-row-actions">
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="workspace-documents" data-id="${escapeAttribute(workspace.id)}">${tableAction('Documents', 'document')}</button>
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="edit-workspace" data-id="${escapeAttribute(workspace.id)}">${tableAction('Edit', 'edit')}</button>
              ${deleted
                ? `<button class="admin-button admin-button--primary admin-button--small" type="button" data-admin-action="restore-workspace" data-id="${escapeAttribute(workspace.id)}">${tableAction('Restore', 'check')}</button>`
                : `<button class="admin-button admin-button--danger admin-button--small" type="button" data-admin-action="delete-workspace" data-id="${escapeAttribute(workspace.id)}">${tableAction('Delete', 'trash')}</button>`}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    el.workspaces.innerHTML = `
      ${list.filters.organization_id ? `
        <section class="admin-scope-banner">
          <div>
            <strong>Organization workspace scope</strong>
            <span>${escapeHtml(list.filters.organization_id)}</span>
          </div>
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="clear-workspace-scope">Clear scope</button>
        </section>
      ` : ''}
      <section class="admin-panel admin-directory-panel admin-directory-panel--workspaces">
        <header class="admin-panel-header admin-directory-panel-header">
          <div>
            <p class="admin-eyebrow">Tenant directory</p>
            <h2>All workspaces</h2>
            <p class="admin-panel-description">Plan and deletion changes are persisted directly on the workspace record.</p>
          </div>
          <span class="admin-count-pill">${escapeHtml(`${formatCount(list.total)} matching`)}</span>
        </header>
        <div class="admin-filter-bar admin-directory-filter-bar">
          ${directorySearchControl('workspaces', list, 'Search workspaces', 'Name, organization, or UUID…')}
          <label class="admin-filter-field">
            <span>Status</span>
            <select class="admin-select" data-admin-filter data-view="workspaces" data-key="status">
              <option value="all" ${list.filters.status === 'all' ? 'selected' : ''}>All states</option>
              <option value="active" ${list.filters.status === 'active' ? 'selected' : ''}>Active</option>
              <option value="deleted" ${list.filters.status === 'deleted' ? 'selected' : ''}>Deleted</option>
            </select>
          </label>
          <label class="admin-filter-field">
            <span>Plan</span>
            <select class="admin-select" data-admin-filter data-view="workspaces" data-key="plan">
              <option value="all" ${list.filters.plan === 'all' ? 'selected' : ''}>All plans</option>
              ${WORKSPACE_PLANS.map((plan) => `<option value="${escapeAttribute(plan)}" ${list.filters.plan === plan ? 'selected' : ''}>${escapeHtml(humanize(plan))}</option>`).join('')}
            </select>
          </label>
          ${directoryResetButton('workspaces', list)}
          ${directoryFilterStatus('workspaces', list, 'workspaces')}
        </div>
        <div class="admin-table-shell admin-directory-table-shell">
          <table class="admin-table admin-directory-table admin-directory-table--workspaces">
            <thead>
              <tr>
                <th>Workspace</th>
                <th>Plan</th>
                <th>Membership</th>
                <th>Content</th>
                <th>Status</th>
                <th class="admin-table-actions">Actions</th>
              </tr>
            </thead>
            <tbody>${rows || emptyTable('workspaces', 6, list, 'workspaces', 'Tenant workspaces will appear here when they are provisioned.')}</tbody>
          </table>
        </div>
        ${listPagination('workspaces', list)}
      </section>
    `;
  }

  function renderProjects() {
    const list = state.projects;
    const rows = list.items.map((project) => {
      const deleted = Boolean(project.deleted_at);
      const archived = Boolean(project.archived_at);
      const lifecycle = deleted ? 'Deleted' : archived ? 'Archived' : 'Active';
      return `
        <tr class="admin-directory-row${deleted ? ' is-muted-row' : archived ? ' is-archived-row' : ''}" data-directory-state="${deleted ? 'deleted' : archived ? 'archived' : 'active'}">
          <td data-label="Project">
            <button class="admin-entity-button" type="button" data-admin-action="open-project-detail" data-id="${escapeAttribute(project.id)}">
              <span class="admin-avatar admin-avatar--project">${escapeHtml(initials(project.name))}</span>
              <span>
                <strong>${escapeHtml(project.name)}</strong>
                <small>${escapeHtml(project.description || 'No project description')}</small>
                <code>${escapeHtml(project.id)}</code>
              </span>
            </button>
          </td>
          <td data-label="Workspace">
            <button class="admin-text-button" type="button" data-admin-action="project-workspace" data-id="${escapeAttribute(project.workspace_id)}">${escapeHtml(project.workspace_name)}</button>
            <small>${escapeHtml(project.workspace_id)}</small>
          </td>
          <td data-label="Footprint">
            <strong>${escapeHtml(formatCount(project.member_count))} direct members</strong>
            <small>${escapeHtml(formatCount(project.document_count))} live · ${escapeHtml(formatCount(project.trashed_document_count))} trashed documents</small>
          </td>
          <td data-label="Status">
            ${badge(lifecycle, deleted ? 'danger' : archived ? 'warning' : 'online')}
            <small>${escapeHtml(deleted ? formatDate(project.deleted_at) : archived ? `Archived ${formatDate(project.archived_at)}` : `Updated ${relativeTime(project.updated_at)}`)}</small>
          </td>
          <td class="admin-table-actions" data-label="Actions">
            <div class="admin-row-actions">
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="project-documents" data-id="${escapeAttribute(project.id)}">${tableAction('Documents', 'document')}</button>
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="edit-project" data-id="${escapeAttribute(project.id)}">${tableAction('Edit', 'edit')}</button>
              ${deleted
                ? `<button class="admin-button admin-button--primary admin-button--small" type="button" data-admin-action="restore-project" data-id="${escapeAttribute(project.id)}">${tableAction('Restore', 'check')}</button>`
                : archived
                  ? `<button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="unarchive-project" data-id="${escapeAttribute(project.id)}">${tableAction('Unarchive', 'folder')}</button>`
                  : `<button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="archive-project" data-id="${escapeAttribute(project.id)}">${tableAction('Archive', 'folder')}</button>`}
              ${deleted ? '' : `<button class="admin-button admin-button--danger admin-button--small" type="button" data-admin-action="delete-project" data-id="${escapeAttribute(project.id)}">${tableAction('Delete', 'trash')}</button>`}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    el.projects.innerHTML = `
      ${list.filters.workspace_id ? `
        <section class="admin-scope-banner">
          <div>
            <strong>Workspace project scope</strong>
            <span>${escapeHtml(list.filters.workspace_id)}</span>
          </div>
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="clear-project-scope">Clear scope</button>
        </section>
      ` : ''}
      <section class="admin-panel admin-directory-panel admin-directory-panel--projects">
        <header class="admin-panel-header admin-directory-panel-header">
          <div>
            <p class="admin-eyebrow">Global project directory</p>
            <h2>Projects across every workspace</h2>
            <p class="admin-panel-description">Archive is a visible organizational state. Delete is a reversible lifecycle state.</p>
          </div>
          <span class="admin-count-pill">${escapeHtml(`${formatCount(list.total)} matching`)}</span>
        </header>
        <div class="admin-filter-bar admin-filter-bar--compact admin-directory-filter-bar">
          ${directorySearchControl('projects', list, 'Search projects', 'Name, description, workspace, or UUID…')}
          <label class="admin-filter-field">
            <span>Status</span>
            <select class="admin-select" data-admin-filter data-view="projects" data-key="status">
              <option value="all" ${list.filters.status === 'all' ? 'selected' : ''}>All states</option>
              <option value="active" ${list.filters.status === 'active' ? 'selected' : ''}>Active</option>
              <option value="archived" ${list.filters.status === 'archived' ? 'selected' : ''}>Archived</option>
              <option value="deleted" ${list.filters.status === 'deleted' ? 'selected' : ''}>Deleted</option>
            </select>
          </label>
          ${directoryResetButton('projects', list)}
          ${directoryFilterStatus('projects', list, 'projects')}
        </div>
        <div class="admin-table-shell admin-directory-table-shell">
          <table class="admin-table admin-table--wide admin-directory-table admin-directory-table--projects">
            <thead>
              <tr>
                <th>Project</th>
                <th>Workspace</th>
                <th>Footprint</th>
                <th>Status</th>
                <th class="admin-table-actions">Actions</th>
              </tr>
            </thead>
            <tbody>${rows || emptyTable('projects', 5, list, 'projects', 'Workspace projects will appear here when they are created.')}</tbody>
          </table>
        </div>
        ${listPagination('projects', list)}
      </section>
    `;
  }

  function renderDocuments() {
    const list = state.documents;
    const rows = list.items.map((document) => {
      const trashed = Boolean(document.deleted_at);
      return `
        <tr class="admin-directory-row${trashed ? ' is-muted-row' : ''}" data-directory-state="${trashed ? 'trashed' : 'live'}">
          <td data-label="Document">
            <button class="admin-entity-button admin-document-entity" type="button" data-admin-action="open-document-detail" data-id="${escapeAttribute(document.id)}">
              ${documentThumbnail(document)}
              <span class="admin-document-copy">
                <strong>${escapeHtml(document.name)}</strong>
                <small class="admin-document-project">${escapeHtml(document.project_name || 'No project')}</small>
                <code class="admin-document-id">${escapeHtml(document.id)}</code>
              </span>
            </button>
          </td>
          <td data-label="Kind">${badge(humanize(document.kind), document.kind === 'board' ? 'warning' : 'view')}</td>
          <td data-label="Workspace">
            <button class="admin-text-button" type="button" data-admin-action="document-workspace" data-id="${escapeAttribute(document.workspace_id)}">${escapeHtml(document.workspace_name)}</button>
            <small>${escapeHtml(document.workspace_id)}</small>
          </td>
          <td data-label="Owner">
            <button class="admin-text-button" type="button" data-admin-action="document-owner" data-id="${escapeAttribute(document.owner_user_id)}">${escapeHtml(document.owner_display_name)}</button>
            <small>${escapeHtml(document.owner_email)}</small>
          </td>
          <td data-label="Sync">
            <strong>Update ${escapeHtml(formatCount(document.latest_update_seq))}</strong>
            <small>Snapshot ${escapeHtml(formatCount(document.latest_snapshot_seq))} · ${escapeHtml(relativeTime(document.updated_at))}</small>
          </td>
          <td data-label="Status">
            ${badge(trashed ? 'Trashed' : 'Live', trashed ? 'danger' : 'online')}
            <small>${escapeHtml(trashed ? formatDate(document.deleted_at) : formatDate(document.updated_at))}</small>
          </td>
          <td class="admin-table-actions" data-label="Actions">
            <div class="admin-row-actions">
              ${trashed ? '' : `<a class="admin-button admin-button--secondary admin-button--small" href="${escapeAttribute(documentUrl(document))}" target="_blank" rel="noopener">${tableAction('Open', 'external-link')}</a>`}
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="edit-document" data-id="${escapeAttribute(document.id)}">${tableAction('Edit', 'edit')}</button>
              ${trashed
                ? `<button class="admin-button admin-button--primary admin-button--small" type="button" data-admin-action="restore-document" data-id="${escapeAttribute(document.id)}">${tableAction('Restore', 'check')}</button>`
                : `<button class="admin-button admin-button--danger admin-button--small" type="button" data-admin-action="trash-document" data-id="${escapeAttribute(document.id)}">${tableAction('Trash', 'trash')}</button>`}
            </div>
          </td>
        </tr>
      `;
    }).join('');
    const scoped = list.filters.workspace_id || list.filters.project_id || list.filters.owner_id;

    el.documents.innerHTML = `
      ${scoped ? `
        <section class="admin-scope-banner">
          <div>
            <strong>Scoped content view</strong>
            <span>${[
              list.filters.workspace_id ? `Workspace ${escapeHtml(list.filters.workspace_id)}` : '',
              list.filters.project_id ? `Project ${escapeHtml(list.filters.project_id)}` : '',
              list.filters.owner_id ? `Owner ${escapeHtml(list.filters.owner_id)}` : '',
            ].filter(Boolean).join(' · ')}</span>
          </div>
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="clear-document-scope">Clear scope</button>
        </section>
      ` : ''}
      <section class="admin-panel admin-directory-panel admin-directory-panel--documents admin-documents-panel">
        <header class="admin-panel-header admin-directory-panel-header admin-documents-panel-header">
          <div>
            <p class="admin-eyebrow">Global content directory</p>
            <h2>Design and board documents</h2>
            <p class="admin-panel-description">Opening a document uses the normal application route and still respects normal user authorization.</p>
          </div>
          <span class="admin-count-pill">${escapeHtml(`${formatCount(list.total)} matching`)}</span>
        </header>
        <div class="admin-filter-bar admin-directory-filter-bar">
          ${directorySearchControl('documents', list, 'Search documents', 'Name, workspace, owner email, or UUID…')}
          <label class="admin-filter-field">
            <span>Status</span>
            <select class="admin-select" data-admin-filter data-view="documents" data-key="status">
              <option value="all" ${list.filters.status === 'all' ? 'selected' : ''}>All states</option>
              <option value="live" ${list.filters.status === 'live' ? 'selected' : ''}>Live</option>
              <option value="trashed" ${list.filters.status === 'trashed' ? 'selected' : ''}>Trashed</option>
            </select>
          </label>
          <label class="admin-filter-field">
            <span>Kind</span>
            <select class="admin-select" data-admin-filter data-view="documents" data-key="kind">
              <option value="all" ${list.filters.kind === 'all' ? 'selected' : ''}>All kinds</option>
              <option value="design" ${list.filters.kind === 'design' ? 'selected' : ''}>Design</option>
              <option value="board" ${list.filters.kind === 'board' ? 'selected' : ''}>Board</option>
            </select>
          </label>
          ${directoryResetButton('documents', list)}
          ${directoryFilterStatus('documents', list, 'documents')}
        </div>
        <div class="admin-table-shell admin-directory-table-shell admin-documents-table-shell">
          <table class="admin-table admin-table--wide admin-directory-table admin-directory-table--documents admin-documents-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Kind</th>
                <th>Workspace</th>
                <th>Owner</th>
                <th>Sync</th>
                <th>Status</th>
                <th class="admin-table-actions">Actions</th>
              </tr>
            </thead>
            <tbody>${rows || emptyTable('documents', 7, list, 'documents', 'Design and board documents will appear here when content is created.')}</tbody>
          </table>
        </div>
        ${listPagination('documents', list)}
      </section>
    `;
  }

  function renderJobs() {
    const list = state.jobs;
    const visibleRangeStart = list.items.length ? list.offset + 1 : 0;
    const visibleRangeEnd = list.items.length ? Math.min(list.offset + list.items.length, list.total) : 0;
    const visibleCounts = list.items.reduce((counts, job) => {
      const status = String(job.status || 'unknown').toLowerCase();
      counts[status] = (counts[status] || 0) + 1;
      return counts;
    }, {});
    const activeFilterCount = [
      list.filters.q,
      list.filters.status !== 'all' ? list.filters.status : '',
      list.filters.kind !== 'all' ? list.filters.kind : '',
      list.filters.workspace_id,
    ].filter(Boolean).length;
    const rows = list.items.map((job) => {
      const status = String(job.status || '').toLowerCase();
      const terminal = status !== 'in_progress';
      const failed = status === 'failed';
      const active = status === 'in_progress';
      const result = job.result && typeof job.result === 'object' ? job.result : null;
      const resultKeyCount = result ? Object.keys(result).length : 0;
      const resultFormat = result && result.format ? humanize(result.format) : '';
      const workspaceRemoved = job.workspace_name === 'Removed workspace';
      return `
        <tr class="admin-job-row is-${escapeAttribute(status)}${failed ? ' is-error-row' : ''}" data-job-status="${escapeAttribute(status)}">
          <td class="admin-job-identity-cell" data-label="Job">
            <button class="admin-job-row-entity" type="button" data-admin-action="open-job-detail" data-id="${escapeAttribute(job.id)}" aria-label="Inspect ${escapeAttribute(humanize(job.kind))} job ${escapeAttribute(job.id)}">
              <span class="admin-job-mark admin-job-row-mark is-${escapeAttribute(status)}" aria-hidden="true">${escapeHtml(initials(job.kind))}<i></i></span>
              <span class="admin-job-row-copy">
                <span class="admin-job-kind-line"><strong>${escapeHtml(humanize(job.kind))}</strong><em>Pipeline job</em></span>
                <code title="${escapeAttribute(job.id)}">${escapeHtml(job.id)}</code>
              </span>
            </button>
          </td>
          <td class="admin-job-status-cell" data-label="Status">
            <div class="admin-job-row-status">
              ${badge(humanize(job.status), statusTone(job.status))}
              <small><i aria-hidden="true"></i>${escapeHtml(active ? 'Worker active' : 'Terminal record')}</small>
            </div>
          </td>
          <td class="admin-job-scope-cell" data-label="Scope">
            <div class="admin-job-row-scope">
              <button class="admin-job-scope-record${workspaceRemoved ? ' is-removed' : ''}" type="button" data-admin-action="job-workspace" data-id="${escapeAttribute(job.workspace_id)}" aria-label="Open workspace ${escapeAttribute(job.workspace_name)}">
                <span aria-hidden="true">${icon('building')}</span>
                <span><small>Workspace</small><strong title="${escapeAttribute(job.workspace_name)}">${escapeHtml(job.workspace_name)}</strong></span>
              </button>
              ${job.document_id ? `
                <button class="admin-job-scope-record" type="button" data-admin-action="job-document" data-id="${escapeAttribute(job.document_id)}" aria-label="Inspect document ${escapeAttribute(job.document_name || job.document_id)}">
                  <span aria-hidden="true">${icon('document')}</span>
                  <span><small>Document</small><strong title="${escapeAttribute(job.document_name || job.document_id)}">${escapeHtml(job.document_name || 'Removed document')}</strong></span>
                </button>
              ` : `
                <span class="admin-job-scope-record is-empty">
                  <span aria-hidden="true">${icon('document')}</span>
                  <span><small>Document</small><strong>Not attached</strong></span>
                </span>
              `}
            </div>
          </td>
          <td class="admin-job-execution-cell" data-label="Execution">
            <span class="admin-job-cell-label">Execution</span>
            <div class="admin-job-row-execution">
              <span aria-hidden="true">${icon('target')}</span>
              <div><strong>${escapeHtml(formatCount(job.attempts))} attempt${Number(job.attempts) === 1 ? '' : 's'}</strong><small>${escapeHtml(formatDuration(job.started_at, job.finished_at))} runtime</small></div>
            </div>
            <time datetime="${escapeAttribute(job.started_at)}">Started ${escapeHtml(relativeTime(job.started_at))}</time>
          </td>
          <td class="admin-job-outcome-cell" data-label="Outcome">
            <span class="admin-job-cell-label">Outcome</span>
            <button class="admin-job-row-outcome${failed ? ' is-error' : active ? ' is-active' : ' is-success'}" type="button" data-admin-action="open-job-detail" data-id="${escapeAttribute(job.id)}" aria-label="Inspect ${escapeAttribute(failed ? 'job failure' : active ? 'active job' : 'job result')}">
              <span aria-hidden="true">${icon(failed ? 'warning' : active ? 'sessions' : 'check')}</span>
              <span>
                <strong>${escapeHtml(failed ? 'Execution failed' : active ? 'Processing' : job.result ? 'Result available' : 'Completed')}</strong>
                <small title="${escapeAttribute(job.error || '')}">${escapeHtml(failed
                  ? job.error
                  : active
                    ? 'Awaiting terminal output'
                    : resultKeyCount
                      ? `${resultFormat ? `${resultFormat} · ` : ''}${formatCount(resultKeyCount)} payload fields`
                      : 'No structured payload')}</small>
              </span>
              <i aria-hidden="true">${icon('arrow-right')}</i>
            </button>
          </td>
          <td class="admin-table-actions" data-label="Actions">
            <div class="admin-row-actions">
              <button class="admin-button admin-button--secondary admin-button--small admin-job-inspect-action" type="button" data-admin-action="open-job-detail" data-id="${escapeAttribute(job.id)}">${tableAction('Inspect', 'eye')}</button>
              ${terminal ? `<button class="admin-button admin-button--danger admin-button--small" type="button" data-admin-action="delete-job" data-id="${escapeAttribute(job.id)}">${tableAction('Delete', 'trash')}</button>` : `<span class="admin-job-row-lock" title="Active jobs cannot be deleted">${icon('shield')}<span>Protected</span></span>`}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    const emptyRows = `
      <tr class="admin-jobs-empty-row">
        <td colspan="6">
          <div class="admin-jobs-empty-state">
            <span>${icon(activeFilterCount ? 'search' : 'chart')}</span>
            <div><strong>${activeFilterCount ? 'No matching executions' : 'No pipeline records yet'}</strong><p>${activeFilterCount ? 'Try a broader search or clear the active filters.' : 'Imports, exports, conversions, and thumbnail work will appear here.'}</p></div>
            ${activeFilterCount ? `<button class="admin-button admin-button--secondary" type="button" data-admin-action="reset-filters" data-view="jobs">Clear filters</button>` : ''}
          </div>
        </td>
      </tr>
    `;

    el.jobs.innerHTML = `
      ${list.filters.workspace_id ? `
        <section class="admin-scope-banner">
          <div>
            <strong>Workspace job scope</strong>
            <span>${escapeHtml(list.filters.workspace_id)}</span>
          </div>
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="clear-job-scope">Clear scope</button>
        </section>
      ` : ''}
      <section class="admin-panel admin-directory-panel admin-directory-panel--jobs admin-jobs-panel">
        <header class="admin-panel-header admin-directory-panel-header admin-jobs-panel-header">
          <div class="admin-jobs-title-block">
            <span class="admin-jobs-panel-mark" aria-hidden="true">${icon('chart')}</span>
            <div>
              <p class="admin-eyebrow">Durable pipeline records</p>
              <h2>Job executions</h2>
              <p class="admin-panel-description">Trace worker state, product scope, runtime, diagnostics, and terminal output from one operational list.</p>
            </div>
          </div>
          <div class="admin-jobs-insight-strip" aria-label="Visible job summary">
            <article><span>Matching</span><strong>${escapeHtml(formatCount(list.total))}</strong><small>All result pages</small></article>
            <article class="is-active"><span>Processing</span><strong>${escapeHtml(formatCount(visibleCounts.in_progress || 0))}</strong><small>Visible workers</small></article>
            <article class="is-complete"><span>Completed</span><strong>${escapeHtml(formatCount(visibleCounts.completed || 0))}</strong><small>Visible results</small></article>
            <article class="is-failed"><span>Attention</span><strong>${escapeHtml(formatCount(visibleCounts.failed || 0))}</strong><small>Visible failures</small></article>
          </div>
        </header>
        <div class="admin-filter-bar admin-directory-filter-bar admin-jobs-filter-bar">
          ${directorySearchControl('jobs', list, 'Search pipeline records', 'Job UUID, workspace, document, or error…')}
          <label class="admin-filter-field">
            <span>Status</span>
            <select class="admin-select" data-admin-filter data-view="jobs" data-key="status">
              <option value="all" ${list.filters.status === 'all' ? 'selected' : ''}>All statuses</option>
              <option value="in_progress" ${list.filters.status === 'in_progress' ? 'selected' : ''}>In progress</option>
              <option value="completed" ${list.filters.status === 'completed' ? 'selected' : ''}>Completed</option>
              <option value="failed" ${list.filters.status === 'failed' ? 'selected' : ''}>Failed</option>
            </select>
          </label>
          <label class="admin-filter-field">
            <span>Kind</span>
            <select class="admin-select" data-admin-filter data-view="jobs" data-key="kind">
              <option value="all" ${list.filters.kind === 'all' ? 'selected' : ''}>All kinds</option>
              <option value="import" ${list.filters.kind === 'import' ? 'selected' : ''}>Import</option>
              <option value="export" ${list.filters.kind === 'export' ? 'selected' : ''}>Export</option>
              <option value="convert" ${list.filters.kind === 'convert' ? 'selected' : ''}>Convert</option>
              <option value="thumbnail" ${list.filters.kind === 'thumbnail' ? 'selected' : ''}>Thumbnail</option>
            </select>
          </label>
          <div class="admin-jobs-filter-actions">
            ${directoryResetButton('jobs', list)}
          </div>
          ${directoryFilterStatus('jobs', list, 'jobs')}
        </div>
        <div class="admin-jobs-list-heading">
          <div><span aria-hidden="true"></span><strong>Newest executions first</strong><small>Open any identity or outcome to investigate the durable record.</small></div>
          <span>${escapeHtml(`${formatCount(visibleRangeStart)}–${formatCount(visibleRangeEnd)}`)} of ${escapeHtml(formatCount(list.total))}</span>
        </div>
        <div class="admin-table-shell admin-jobs-table-shell">
          <table class="admin-table admin-jobs-table">
            <colgroup>
              <col class="admin-jobs-col-identity" />
              <col class="admin-jobs-col-status" />
              <col class="admin-jobs-col-scope" />
              <col class="admin-jobs-col-execution" />
              <col class="admin-jobs-col-outcome" />
              <col class="admin-jobs-col-actions" />
            </colgroup>
            <thead>
              <tr>
                <th>Job</th>
                <th>Status</th>
                <th>Scope</th>
                <th>Execution</th>
                <th>Outcome</th>
                <th class="admin-table-actions">Actions</th>
              </tr>
            </thead>
            <tbody>${rows || emptyRows}</tbody>
          </table>
        </div>
        ${listPagination('jobs', list)}
      </section>
    `;
  }

  function renderAccess() {
    const list = state.access;
    const stats = list.stats || {};
    const rows = list.items.map((item) => {
      const pending = item.status === 'pending';
      const isInvite = item.kind === 'workspace_invite';
      return `
        <tr class="admin-directory-row${item.status === 'expired' || item.status === 'cancelled' || item.status === 'denied' ? ' is-muted-row' : ''}" data-directory-state="${escapeAttribute(item.status)}">
          <td data-label="Access record">
            <button class="admin-entity-button admin-entity-button--compact" type="button" data-admin-action="open-access-detail" data-id="${escapeAttribute(item.id)}">
              <span class="admin-job-mark">${escapeHtml(isInvite ? 'IN' : 'SR')}</span>
              <span>
                <strong>${escapeHtml(isInvite ? 'Workspace invite' : 'Seat request')}</strong>
                <small>${escapeHtml(item.token_prefix || item.source || 'Product access')}</small>
                <code>${escapeHtml(item.id)}</code>
              </span>
            </button>
          </td>
          <td data-label="Recipient">
            <strong>${escapeHtml(item.display_name || item.email)}</strong>
            <small>${escapeHtml(item.email)}</small>
          </td>
          <td data-label="Workspace">
            <button class="admin-text-button" type="button" data-admin-action="access-workspace" data-id="${escapeAttribute(item.workspace_id)}">${escapeHtml(item.workspace_name)}</button>
            <small>${escapeHtml(item.workspace_id)}</small>
          </td>
          <td data-label="Requested role">
            <strong>${escapeHtml(humanize(item.role))}</strong>
            <small>${escapeHtml(item.current_role ? `Current: ${humanize(item.current_role)}` : item.invited_by_label || 'Pending invite')}</small>
          </td>
          <td data-label="Status">
            ${badge(humanize(item.status), statusTone(item.status))}
            <small>${escapeHtml(pending ? `Expires ${formatDate(item.expires_at)}` : item.decided_at ? `Decided ${formatDate(item.decided_at)}` : formatDate(item.expires_at))}</small>
          </td>
          <td class="admin-table-actions" data-label="Actions">
            <div class="admin-row-actions">
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="open-access-detail" data-id="${escapeAttribute(item.id)}">${tableAction('Details', 'eye')}</button>
              ${pending && isInvite
                ? `<button class="admin-button admin-button--danger admin-button--small" type="button" data-admin-action="cancel-access-invite" data-id="${escapeAttribute(item.id)}">${tableAction('Cancel invite', 'close')}</button>`
                : ''}
              ${pending && !isInvite
                ? `
                  <button class="admin-button admin-button--primary admin-button--small" type="button" data-admin-action="approve-seat-request" data-id="${escapeAttribute(item.id)}">${tableAction('Approve', 'check')}</button>
                  <button class="admin-button admin-button--danger admin-button--small" type="button" data-admin-action="deny-seat-request" data-id="${escapeAttribute(item.id)}">${tableAction('Deny', 'close')}</button>
                `
                : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    el.access.innerHTML = `
      <section class="admin-metric-grid admin-metric-grid--four">
        ${metricCard('Pending invites', stats.pending_invites, 'Unaccepted, unexpired workspace invitations', Number(stats.pending_invites) ? 'warning' : 'success', 'review-pending-invites')}
        ${metricCard('Pending seat requests', stats.pending_seat_requests, 'Requests awaiting a product decision', Number(stats.pending_seat_requests) ? 'warning' : 'success', 'review-pending-seats')}
        ${metricCard('Expired access', stats.expired_requests, 'Stale invites and requests retained for investigation', Number(stats.expired_requests) ? 'warning' : '')}
        ${metricCard('Matching records', list.total, 'Current filtered access history')}
      </section>
      ${list.filters.workspace_id ? `
        <section class="admin-scope-banner">
          <div>
            <strong>Workspace access scope</strong>
            <span>${escapeHtml(list.filters.workspace_id)}</span>
          </div>
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="clear-access-scope">Clear scope</button>
        </section>
      ` : ''}
      <section class="admin-panel admin-directory-panel admin-directory-panel--access">
        <header class="admin-panel-header admin-directory-panel-header">
          <div>
            <p class="admin-eyebrow">Global access queue</p>
            <h2>Workspace invitations and seat requests</h2>
            <p class="admin-panel-description">Owner decisions are globally audited. Seat decisions notify the user without impersonating an application account.</p>
          </div>
          <span class="admin-count-pill">${escapeHtml(`${formatCount(list.total)} matching`)}</span>
        </header>
        <div class="admin-filter-bar admin-directory-filter-bar">
          ${directorySearchControl('access', list, 'Search access', 'Email, user, workspace, token prefix, or UUID…')}
          <label class="admin-filter-field">
            <span>Kind</span>
            <select class="admin-select" data-admin-filter data-view="access" data-key="kind">
              <option value="all" ${list.filters.kind === 'all' ? 'selected' : ''}>All access</option>
              <option value="workspace_invite" ${list.filters.kind === 'workspace_invite' ? 'selected' : ''}>Workspace invites</option>
              <option value="seat_request" ${list.filters.kind === 'seat_request' ? 'selected' : ''}>Seat requests</option>
            </select>
          </label>
          <label class="admin-filter-field">
            <span>Status</span>
            <select class="admin-select" data-admin-filter data-view="access" data-key="status">
              <option value="all" ${list.filters.status === 'all' ? 'selected' : ''}>All statuses</option>
              <option value="pending" ${list.filters.status === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="accepted" ${list.filters.status === 'accepted' ? 'selected' : ''}>Accepted</option>
              <option value="approved" ${list.filters.status === 'approved' ? 'selected' : ''}>Approved</option>
              <option value="denied" ${list.filters.status === 'denied' ? 'selected' : ''}>Denied</option>
              <option value="cancelled" ${list.filters.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
              <option value="expired" ${list.filters.status === 'expired' ? 'selected' : ''}>Expired</option>
            </select>
          </label>
          ${directoryResetButton('access', list)}
          ${directoryFilterStatus('access', list, 'access records')}
        </div>
        <div class="admin-table-shell admin-directory-table-shell">
          <table class="admin-table admin-table--wide admin-directory-table admin-directory-table--access">
            <thead>
              <tr>
                <th>Access record</th>
                <th>Recipient</th>
                <th>Workspace</th>
                <th>Requested role</th>
                <th>Status</th>
                <th class="admin-table-actions">Actions</th>
              </tr>
            </thead>
            <tbody>${rows || emptyTable('access', 6, list, 'access records', 'Workspace invitations and seat requests will appear here as they are created.')}</tbody>
          </table>
        </div>
        ${listPagination('access', list)}
      </section>
    `;
  }

  function renderAudit() {
    const list = state.audit;
    const rows = list.items.map((entry) => `
      <tr class="admin-directory-row" data-directory-state="recorded">
        <td data-label="Action">
          <strong>${escapeHtml(humanize(entry.action))}</strong>
          <code>${escapeHtml(entry.action)}</code>
        </td>
        <td data-label="Target">
          ${badge(humanize(entry.target_type), 'view')}
          <button class="admin-text-button admin-text-button--block" type="button" data-admin-action="open-audit-target" data-target-type="${escapeAttribute(entry.target_type)}" data-target-id="${escapeAttribute(entry.target_id || '')}">
            ${escapeHtml(entry.target_label || entry.target_id || 'System scope')}
          </button>
        </td>
        <td data-label="Actor and note">
          <strong>${escapeHtml(entry.actor_label)}</strong>
          <small>${escapeHtml(entry.note || 'No operator note')}</small>
        </td>
        <td data-label="Time">
          <strong>${escapeHtml(relativeTime(entry.created_at))}</strong>
          <small>${escapeHtml(formatDate(entry.created_at))}</small>
        </td>
        <td class="admin-table-actions" data-label="Details">
          <button class="admin-button admin-button--secondary admin-button--small" type="button" data-admin-action="open-audit-detail" data-id="${escapeAttribute(entry.id)}">${tableAction('Metadata', 'info')}</button>
        </td>
      </tr>
    `).join('');

    el.audit.innerHTML = `
      <section class="admin-panel admin-directory-panel admin-directory-panel--audit">
        <header class="admin-panel-header admin-directory-panel-header">
          <div>
            <p class="admin-eyebrow">Immutable owner trail</p>
            <h2>Product-admin audit log</h2>
            <p class="admin-panel-description">This log is intentionally separate from workspace audit records because its targets can be global.</p>
          </div>
          <span class="admin-count-pill">${escapeHtml(`${formatCount(list.total)} matching`)}</span>
        </header>
        <div class="admin-filter-bar admin-directory-filter-bar">
          ${directorySearchControl('audit', list, 'Search audit', 'Action, target, label, or note…')}
          <label class="admin-filter-field">
            <span>Exact action</span>
            <input class="admin-input" type="text" value="${escapeAttribute(list.filters.action)}" placeholder="user.updated" data-admin-filter data-view="audit" data-key="action" />
          </label>
          <label class="admin-filter-field">
            <span>Target type</span>
            <input class="admin-input" type="text" value="${escapeAttribute(list.filters.target_type)}" placeholder="user, workspace…" data-admin-filter data-view="audit" data-key="target_type" />
          </label>
          ${directoryResetButton('audit', list)}
          ${directoryFilterStatus('audit', list, 'audit entries')}
        </div>
        <div class="admin-table-shell admin-directory-table-shell">
          <table class="admin-table admin-directory-table admin-directory-table--audit">
            <thead>
              <tr>
                <th>Action</th>
                <th>Target</th>
                <th>Actor and note</th>
                <th>Time</th>
                <th class="admin-table-actions">Details</th>
              </tr>
            </thead>
            <tbody>${rows || emptyTable('audit', 5, list, 'audit entries', 'Owner mutations will appear here as actions are recorded.')}</tbody>
          </table>
        </div>
        ${listPagination('audit', list)}
      </section>
    `;
  }

  function securityOperationCard(key, title, detail, impact, tone = '') {
    const operationIcon = tone === 'danger'
      ? 'alert-circle'
      : tone === 'telegram'
        ? 'telegram'
        : 'key';
    return `
      <article class="admin-operation-card${tone ? ` is-${escapeAttribute(tone)}` : ''}">
        <div>
          <span class="admin-operation-icon" aria-hidden="true">${icon(operationIcon)}</span>
          <div>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(detail)}</p>
          </div>
        </div>
        <footer>
          <small>${escapeHtml(impact)}</small>
          <button class="admin-button ${tone === 'danger' ? 'admin-button--danger' : 'admin-button--secondary'}" type="button" data-admin-action="security-operation" data-operation="${escapeAttribute(key)}">
            Review action
          </button>
        </footer>
      </article>
    `;
  }

  function renderSecurity() {
    const security = state.security.data;
    if (!security) {
      el.security.innerHTML = loadingPanel('Loading security operations…');
      return;
    }
    const totalUsers = Number((state.overview.data && state.overview.data.stats && state.overview.data.stats.total_users)
      || (state.sessionStats && state.sessionStats.total_users)
      || 0);
    const totpPercent = totalUsers > 0 ? Math.round((Number(security.users_with_totp) / totalUsers) * 100) : 0;
    const phonePercent = totalUsers > 0 ? Math.round((Number(security.users_with_verified_phone) / totalUsers) * 100) : 0;

    el.security.innerHTML = `
      <section class="admin-security-hero">
        <div>
          <div class="admin-live-chip ${security.telegram_configured ? '' : 'is-warning'}"><i aria-hidden="true"></i>${security.telegram_configured ? 'Telegram owner channel ready' : 'Telegram owner channel missing'}</div>
          <p class="admin-eyebrow">Owner security boundary</p>
          <h2>High-impact actions stay visible, typed, and auditable.</h2>
          <p>The product-admin session is separate from application users. Global revocations never silently sign out the current owner session unless you explicitly log out.</p>
        </div>
        <div class="admin-security-identity">
          <span>Private Telegram target</span>
          <strong>${escapeHtml(security.telegram_chat_id_masked || 'Not configured')}</strong>
          ${badge(security.telegram_configured ? 'Configured' : 'Not configured', security.telegram_configured ? 'online' : 'danger')}
        </div>
      </section>

      <section class="admin-metric-grid admin-metric-grid--five">
        ${metricCard('User sessions', security.active_user_sessions, 'Redis application sessions')}
        ${metricCard('Admin sessions', security.active_admin_sessions, 'Current session included')}
        ${metricCard('Rate-limit keys', security.rate_limit_keys, 'Auth and resend cooldowns', Number(security.rate_limit_keys) ? 'warning' : '')}
        ${metricCard('TOTP enrollment', security.users_with_totp, totalUsers ? `${totpPercent}% of all users` : 'No users yet')}
        ${metricCard('Verified phones', security.users_with_verified_phone, totalUsers ? `${phonePercent}% of all users` : 'No users yet')}
      </section>

      <section class="admin-panel">
        <header class="admin-panel-header">
          <div>
            <p class="admin-eyebrow">Global controls</p>
            <h2>Security operations</h2>
            <p class="admin-panel-description">Each operation opens a review modal, requires an exact confirmation phrase, and records an owner audit entry.</p>
          </div>
        </header>
        <div class="admin-operation-grid">
          ${securityOperationCard(
            'clear-rate-limits',
            'Clear authentication rate limits',
            'Remove current login throttles and resend cooldown keys without changing account credentials.',
            `${formatCount(security.rate_limit_keys)} Redis key(s) currently visible`,
            'warning',
          )}
          ${securityOperationCard(
            'revoke-user-sessions',
            'Revoke every user session',
            'Sign out all application users and clear the persisted session table and Redis session indexes.',
            `${formatCount(security.active_user_sessions)} active application session(s)`,
            'danger',
          )}
          ${securityOperationCard(
            'revoke-admin-sessions',
            'Revoke other admin sessions',
            'Invalidate every product-admin session except the one currently authorizing this operation.',
            `${Math.max(0, Number(security.active_admin_sessions) - 1)} other admin session(s)`,
            'danger',
          )}
          ${securityOperationCard(
            'test-telegram',
            'Send Telegram delivery test',
            'Send a timestamped owner-console test through the configured bot and private chat.',
            security.telegram_configured ? 'Delivery channel is configured' : 'Operation will fail until configured',
            'telegram',
          )}
        </div>
      </section>

      <section class="admin-panel">
        <header class="admin-panel-header">
          <div>
            <p class="admin-eyebrow">Runbook</p>
            <h2>Recommended response order</h2>
          </div>
        </header>
        <ol class="admin-runbook">
          <li><span>1</span><div><strong>Investigate first</strong><p>Use Users, Jobs, and Audit Log to identify scope before changing global state.</p></div></li>
          <li><span>2</span><div><strong>Apply the narrowest action</strong><p>Prefer one user's session revocation over a product-wide sign-out whenever possible.</p></div></li>
          <li><span>3</span><div><strong>Verify delivery and recovery</strong><p>Refresh this page and review the audit entry after each operation.</p></div></li>
        </ol>
      </section>
    `;
  }

  async function loadSession() {
    const payload = await apiJson('/v1/app-admin/session', {}, 'Admin session check failed.');
    state.sessionStats = payload;
    return payload;
  }

  async function loadOverview(force = false) {
    if (state.overview.loading) return;
    if (state.overview.loaded && !force) {
      renderOverview();
      return;
    }
    state.overview.loading = true;
    if (!state.overview.data) renderOverview();
    try {
      state.overview.data = await apiJson('/v1/app-admin/overview', {}, 'Could not load the owner overview.');
      state.overview.loaded = true;
      renderOverview();
    } catch (error) {
      el.overview.innerHTML = overviewErrorPanel(error.message || 'Overview failed.');
      throw error;
    } finally {
      state.overview.loading = false;
    }
  }

  function queryForList(list, keys) {
    const params = new URLSearchParams({
      limit: String(list.limit),
      offset: String(list.offset),
    });
    keys.forEach((key) => {
      const value = String(list.filters[key] ?? '').trim();
      if (value && value !== 'all') params.set(key, value);
      if (value === 'all' && ['status', 'kind'].includes(key)) params.set(key, 'all');
    });
    return params;
  }

  async function loadUsers(force = false) {
    const list = state.users;
    if (list.loading && !force) return;
    if (list.loaded && !force) {
      renderUsers();
      return;
    }
    const requestId = ++list.requestId;
    list.loading = true;
    if (!list.loaded) el.users.innerHTML = loadingPanel('Loading application users…');
    try {
      const params = queryForList(list, ['q', 'status']);
      const payload = await apiJson(`/v1/app-admin/users?${params}`, {}, 'Could not load product users.');
      if (requestId !== list.requestId) return;
      list.items = payload.users || [];
      list.total = Number(payload.total || 0);
      list.stats = payload;
      list.loaded = true;
      renderUsers();
    } catch (error) {
      if (requestId !== list.requestId) return;
      el.users.innerHTML = errorPanel('users', error.message || 'Users failed.');
      throw error;
    } finally {
      if (requestId === list.requestId) list.loading = false;
    }
  }

  async function loadOrganizations(force = false) {
    const list = state.organizations;
    if (list.loading && !force) return;
    if (list.loaded && !force) {
      renderOrganizations();
      return;
    }
    const requestId = ++list.requestId;
    list.loading = true;
    if (!list.loaded) el.organizations.innerHTML = loadingPanel('Loading organizations…');
    try {
      const params = queryForList(list, ['q', 'status']);
      const payload = await apiJson(`/v1/app-admin/organizations?${params}`, {}, 'Could not load organizations.');
      if (requestId !== list.requestId) return;
      list.items = payload.organizations || [];
      list.total = Number(payload.total || 0);
      list.loaded = true;
      renderOrganizations();
    } catch (error) {
      if (requestId !== list.requestId) return;
      el.organizations.innerHTML = errorPanel('organizations', error.message || 'Organizations failed.');
      throw error;
    } finally {
      if (requestId === list.requestId) list.loading = false;
    }
  }

  async function loadWorkspaces(force = false) {
    const list = state.workspaces;
    if (list.loading && !force) return;
    if (list.loaded && !force) {
      renderWorkspaces();
      return;
    }
    const requestId = ++list.requestId;
    list.loading = true;
    if (!list.loaded) el.workspaces.innerHTML = loadingPanel('Loading workspaces…');
    try {
      const params = queryForList(list, ['q', 'status', 'plan', 'organization_id']);
      if (list.filters.plan && list.filters.plan !== 'all') params.set('plan', list.filters.plan);
      const payload = await apiJson(`/v1/app-admin/workspaces?${params}`, {}, 'Could not load workspaces.');
      if (requestId !== list.requestId) return;
      list.items = payload.workspaces || [];
      list.total = Number(payload.total || 0);
      list.loaded = true;
      renderWorkspaces();
    } catch (error) {
      if (requestId !== list.requestId) return;
      el.workspaces.innerHTML = errorPanel('workspaces', error.message || 'Workspaces failed.');
      throw error;
    } finally {
      if (requestId === list.requestId) list.loading = false;
    }
  }

  async function loadProjects(force = false) {
    const list = state.projects;
    if (list.loading && !force) return;
    if (list.loaded && !force) {
      renderProjects();
      return;
    }
    const requestId = ++list.requestId;
    list.loading = true;
    if (!list.loaded) el.projects.innerHTML = loadingPanel('Loading projects…');
    try {
      const params = queryForList(list, ['q', 'status', 'workspace_id']);
      const payload = await apiJson(`/v1/app-admin/projects?${params}`, {}, 'Could not load projects.');
      if (requestId !== list.requestId) return;
      list.items = payload.projects || [];
      list.total = Number(payload.total || 0);
      list.loaded = true;
      renderProjects();
    } catch (error) {
      if (requestId !== list.requestId) return;
      el.projects.innerHTML = errorPanel('projects', error.message || 'Projects failed.');
      throw error;
    } finally {
      if (requestId === list.requestId) list.loading = false;
    }
  }

  async function loadDocuments(force = false) {
    const list = state.documents;
    if (list.loading && !force) return;
    if (list.loaded && !force) {
      renderDocuments();
      return;
    }
    const requestId = ++list.requestId;
    list.loading = true;
    if (!list.loaded) el.documents.innerHTML = loadingPanel('Loading documents…');
    try {
      const params = queryForList(list, ['q', 'status', 'kind', 'workspace_id', 'project_id', 'owner_id']);
      const payload = await apiJson(`/v1/app-admin/documents?${params}`, {}, 'Could not load documents.');
      if (requestId !== list.requestId) return;
      list.items = payload.documents || [];
      list.total = Number(payload.total || 0);
      list.loaded = true;
      renderDocuments();
    } catch (error) {
      if (requestId !== list.requestId) return;
      el.documents.innerHTML = errorPanel('documents', error.message || 'Documents failed.');
      throw error;
    } finally {
      if (requestId === list.requestId) list.loading = false;
    }
  }

  async function loadJobs(force = false) {
    const list = state.jobs;
    if (list.loading && !force) return;
    if (list.loaded && !force) {
      renderJobs();
      return;
    }
    const requestId = ++list.requestId;
    list.loading = true;
    if (!list.loaded) el.jobs.innerHTML = loadingPanel('Loading job executions…');
    try {
      const params = queryForList(list, ['q', 'status', 'kind', 'workspace_id']);
      const payload = await apiJson(`/v1/app-admin/jobs?${params}`, {}, 'Could not load jobs.');
      if (requestId !== list.requestId) return;
      list.items = payload.jobs || [];
      list.total = Number(payload.total || 0);
      list.loaded = true;
      renderJobs();
    } catch (error) {
      if (requestId !== list.requestId) return;
      el.jobs.innerHTML = errorPanel('jobs', error.message || 'Jobs failed.');
      throw error;
    } finally {
      if (requestId === list.requestId) list.loading = false;
    }
  }

  async function loadAccess(force = false) {
    const list = state.access;
    if (list.loading && !force) return;
    if (list.loaded && !force) {
      renderAccess();
      return;
    }
    const requestId = ++list.requestId;
    list.loading = true;
    if (!list.loaded) el.access.innerHTML = loadingPanel('Loading access operations…');
    try {
      const params = queryForList(list, ['q', 'kind', 'status', 'workspace_id']);
      const payload = await apiJson(`/v1/app-admin/access?${params}`, {}, 'Could not load access operations.');
      if (requestId !== list.requestId) return;
      list.items = payload.items || [];
      list.total = Number(payload.total || 0);
      list.stats = payload;
      list.loaded = true;
      renderAccess();
    } catch (error) {
      if (requestId !== list.requestId) return;
      el.access.innerHTML = errorPanel('access', error.message || 'Access operations failed.');
      throw error;
    } finally {
      if (requestId === list.requestId) list.loading = false;
    }
  }

  async function loadAudit(force = false) {
    const list = state.audit;
    if (list.loading && !force) return;
    if (list.loaded && !force) {
      renderAudit();
      return;
    }
    const requestId = ++list.requestId;
    list.loading = true;
    if (!list.loaded) el.audit.innerHTML = loadingPanel('Loading owner audit records…');
    try {
      const params = queryForList(list, ['q', 'action', 'target_type']);
      const payload = await apiJson(`/v1/app-admin/audit?${params}`, {}, 'Could not load the audit log.');
      if (requestId !== list.requestId) return;
      list.items = payload.entries || [];
      list.total = Number(payload.total || 0);
      list.loaded = true;
      renderAudit();
    } catch (error) {
      if (requestId !== list.requestId) return;
      el.audit.innerHTML = errorPanel('audit', error.message || 'Audit failed.');
      throw error;
    } finally {
      if (requestId === list.requestId) list.loading = false;
    }
  }

  async function loadSecurity(force = false) {
    if (state.security.loading) return;
    if (state.security.loaded && !force) {
      renderSecurity();
      return;
    }
    state.security.loading = true;
    if (!state.security.data) renderSecurity();
    try {
      state.security.data = await apiJson('/v1/app-admin/security', {}, 'Could not load security state.');
      state.security.loaded = true;
      renderSecurity();
    } catch (error) {
      el.security.innerHTML = errorPanel('security', error.message || 'Security failed.');
      throw error;
    } finally {
      state.security.loading = false;
    }
  }

  async function loadView(view, force = false) {
    switch (view) {
      case 'overview':
        return loadOverview(force);
      case 'users':
        return loadUsers(force);
      case 'organizations':
        return loadOrganizations(force);
      case 'workspaces':
        return loadWorkspaces(force);
      case 'projects':
        return loadProjects(force);
      case 'documents':
        return loadDocuments(force);
      case 'jobs':
        return loadJobs(force);
      case 'access':
        return loadAccess(force);
      case 'audit':
        return loadAudit(force);
      case 'security':
        return loadSecurity(force);
      case 'settings':
        return state.settingsDashboard ? state.settingsDashboard.load(force) : undefined;
      case 'maturity':
        if (force && state.maturityDashboard) {
          return state.maturityDashboard.refreshAll({ manual: true });
        }
        return undefined;
      case 'coverage':
        if (state.coverageDashboard) {
          return force ? state.coverageDashboard.refresh() : undefined;
        }
        return undefined;
      case 'parity':
        if (state.parityOpsDashboard) {
          return force ? state.parityOpsDashboard.refresh() : undefined;
        }
        return undefined;
      default:
        return undefined;
    }
  }

  function resolveViewFromHash() {
    const value = window.location.hash.replace(/^#/, '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(VIEW_META, value) ? value : 'overview';
  }

  async function setActiveView(view, options = {}) {
    const nextView = Object.prototype.hasOwnProperty.call(VIEW_META, view) ? view : 'overview';
    const viewChanged = state.activeView !== nextView;
    state.activeView = nextView;
    const meta = VIEW_META[nextView];
    el.navItems.forEach((item) => {
      const active = item.dataset.adminView === nextView;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-current', active ? 'page' : 'false');
    });
    el.viewPanels.forEach((panel) => {
      panel.hidden = panel.dataset.adminViewPanel !== nextView;
    });
    el.pageEyebrow.textContent = meta.eyebrow;
    el.pageTitle.textContent = meta.title;
    el.pageDescription.textContent = meta.description;
    setButtonLabel(el.refreshButton, meta.refreshLabel);
    setButtonLabel(
      el.quickActionButton,
      nextView === 'parity'
        ? state.parityOpsDashboard?.currentChatActionLabel?.() || 'Prepare selected task'
        : 'Quick action',
    );
    showStatus('');
    if (options.updateHash !== false && window.location.hash !== `#${nextView}`) {
      window.history.replaceState(null, '', `#${nextView}`);
    }
    if (viewChanged && options.resetScroll !== false) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
    try {
      await loadView(nextView, Boolean(options.force));
    } catch (error) {
      showStatus(error.message || `Could not load ${meta.title.toLowerCase()}.`, 'error');
    }
  }

  function invalidate(...views) {
    views.forEach((view) => {
      if (view === 'overview') state.overview.loaded = false;
      if (view === 'security') state.security.loaded = false;
      if (state[view] && Object.prototype.hasOwnProperty.call(state[view], 'loaded')) {
        state[view].loaded = false;
      }
    });
  }

  function findEntity(view, id) {
    return state[view] && Array.isArray(state[view].items)
      ? state[view].items.find((entry) => entry.id === id)
      : null;
  }

  function modalField(label, name, value = '', options = {}) {
    const type = options.type || 'text';
    const required = options.required ? 'required' : '';
    const autofocus = options.autofocus ? 'autofocus' : '';
    const maxLength = options.maxLength ? `maxlength="${Number(options.maxLength)}"` : '';
    const placeholder = options.placeholder ? `placeholder="${escapeAttribute(options.placeholder)}"` : '';
    const help = options.help ? `<small>${escapeHtml(options.help)}</small>` : '';
    if (options.textarea) {
      return `
        <label class="admin-field">
          <span>${escapeHtml(label)}</span>
          <textarea class="admin-textarea" name="${escapeAttribute(name)}" ${required} ${autofocus} ${maxLength} ${placeholder}>${escapeHtml(value)}</textarea>
          ${help}
        </label>
      `;
    }
    return `
      <label class="admin-field">
        <span>${escapeHtml(label)}</span>
        <input class="admin-input" type="${escapeAttribute(type)}" name="${escapeAttribute(name)}" value="${escapeAttribute(value)}" ${required} ${autofocus} ${maxLength} ${placeholder} />
        ${help}
      </label>
    `;
  }

  function modalSelect(label, name, value, options) {
    return `
      <label class="admin-field">
        <span>${escapeHtml(label)}</span>
        <select class="admin-select" name="${escapeAttribute(name)}">
          ${options.map((option) => {
            const optionValue = typeof option === 'string' ? option : option.value;
            const optionLabel = typeof option === 'string' ? humanize(option) : option.label;
            return `<option value="${escapeAttribute(optionValue)}" ${String(value) === String(optionValue) ? 'selected' : ''}>${escapeHtml(optionLabel)}</option>`;
          }).join('')}
        </select>
      </label>
    `;
  }

  function showModalError(message) {
    const error = el.modalBody.querySelector('[data-admin-modal-error]');
    if (!error) return;
    error.hidden = !message;
    error.textContent = message || '';
  }

  function openModal(config) {
    state.modal.onSubmit = typeof config.onSubmit === 'function' ? config.onSubmit : null;
    state.modal.submitLabel = config.submitLabel || '';
    state.modal.submitting = false;
    const modalMode = config.mode || (config.wide ? 'detail' : 'form');
    const modalVariant = config.variant || '';
    el.modal.classList.toggle('admin-modal--wide', Boolean(config.wide));
    el.modal.classList.toggle('admin-modal--danger', config.tone === 'danger');
    el.modal.classList.toggle('admin-modal--command', modalMode === 'command');
    el.modal.classList.toggle('admin-modal--detail', modalMode === 'detail');
    el.modal.classList.toggle('admin-modal--user-detail', modalVariant === 'user-detail');
    el.modal.classList.toggle('admin-modal--document-detail', modalVariant === 'document-detail');
    el.modal.classList.toggle('admin-modal--document-form', modalVariant === 'document-form');
    el.modal.classList.toggle('admin-modal--document-lifecycle', modalVariant === 'document-lifecycle');
    el.modal.classList.toggle('admin-modal--organization-detail', modalVariant === 'organization-detail');
    el.modal.classList.toggle('admin-modal--organization-form', modalVariant === 'organization-form');
    el.modal.classList.toggle('admin-modal--organization-lifecycle', modalVariant === 'organization-lifecycle');
    el.modal.classList.toggle('admin-modal--workspace-detail', modalVariant === 'workspace-detail');
    el.modal.classList.toggle('admin-modal--workspace-form', modalVariant === 'workspace-form');
    el.modal.classList.toggle('admin-modal--workspace-lifecycle', modalVariant === 'workspace-lifecycle');
    el.modal.classList.toggle('admin-modal--job-detail', modalVariant === 'job-detail');
    el.modal.classList.toggle('admin-modal--job-lifecycle', modalVariant === 'job-lifecycle');
    el.modal.dataset.modalMode = modalMode;
    if (modalVariant) el.modal.dataset.modalVariant = modalVariant;
    else delete el.modal.dataset.modalVariant;
    el.modalEyebrow.textContent = config.eyebrow || 'Owner action';
    el.modalTitle.textContent = config.title || 'Action';
    el.modalDescription.textContent = config.description || '';
    el.modalBody.innerHTML = `
      ${config.body || ''}
      <div class="admin-modal-error" data-admin-modal-error role="alert" hidden></div>
    `;
    el.modalBody.scrollTop = 0;
    const submitButton = state.modal.onSubmit
      ? `<button id="adminModalSubmit" class="admin-button ${config.tone === 'danger' ? 'admin-button--danger-solid' : 'admin-button--primary'}" type="submit">${escapeHtml(config.submitLabel || 'Continue')}</button>`
      : '';
    el.modalFooter.innerHTML = `
      ${config.footerNote ? `<span class="admin-modal-footer-note">${escapeHtml(config.footerNote)}</span>` : ''}
      <div class="admin-modal-footer-actions">
        <button class="admin-button admin-button--secondary" type="button" data-admin-modal-close>${escapeHtml(config.cancelLabel || (submitButton ? 'Cancel' : 'Close'))}</button>
        ${submitButton}
      </div>
    `;
    if (!el.modal.open) {
      if (typeof el.modal.showModal === 'function') {
        el.modal.showModal();
      } else {
        el.modal.setAttribute('open', '');
      }
    }
    const autofocus = el.modalBody.querySelector('[autofocus]')
      || el.modalBody.querySelector('input, select, textarea, button');
    window.requestAnimationFrame(() => {
      el.modalBody.scrollTop = 0;
      if (autofocus) {
        window.setTimeout(() => {
          if (!el.modal.open || !autofocus.isConnected) return;
          const activeElement = document.activeElement;
          const focusMovedWithinModal = activeElement
            && activeElement !== autofocus
            && activeElement !== el.modal
            && el.modal.contains(activeElement);
          if (focusMovedWithinModal) return;
          autofocus.focus({ preventScroll: true });
          el.modalBody.scrollTop = 0;
        }, 0);
      }
    });
  }

  function closeModal() {
    state.modal.onSubmit = null;
    state.modal.submitting = false;
    el.modalBody.scrollTop = 0;
    if (el.modal.open && typeof el.modal.close === 'function') {
      el.modal.close();
    } else {
      el.modal.removeAttribute('open');
    }
  }

  function confirmationBody(summary, phrase, options = {}) {
    return `
      <section class="admin-confirmation-summary${options.danger ? ' is-danger' : ''}">
        <span aria-hidden="true">${icon(options.danger ? 'alert-circle' : 'info')}</span>
        <div>
          <strong>${escapeHtml(options.heading || 'Review the impact')}</strong>
          <p>${escapeHtml(summary)}</p>
        </div>
      </section>
      ${phrase ? `
        <label class="admin-field">
          <span>Type <code>${escapeHtml(phrase)}</code> to confirm</span>
          <input class="admin-input admin-confirmation-input" name="confirmation" type="text" autocomplete="off" required autofocus />
        </label>
      ` : ''}
      ${options.note === false ? '' : modalField('Operator note', 'note', '', {
        textarea: true,
        maxLength: 500,
        placeholder: 'Why is this action necessary?',
        help: 'Stored with the owner audit entry when supported by the operation.',
      })}
    `;
  }

  async function refreshAfterMutation(primaryView, message, options = {}) {
    const relatedViews = Array.isArray(options.relatedViews) ? options.relatedViews : [];
    invalidate(primaryView, 'overview', 'audit', ...relatedViews, ...(options.security ? ['security'] : []));
    showToast(message, 'success');
    if (state.activeView === primaryView) {
      try {
        await loadView(primaryView, true);
      } catch (error) {
        showStatus(`${message} Refresh failed: ${error.message || 'unknown error'}`, 'warning');
      }
    }
  }

  function openQuickActions() {
    const actions = [
      {
        action: 'open-users',
        icon: 'search',
        label: 'Find a user',
        detail: 'Inspect identity, footprint, and sessions',
        keywords: 'account email identity sessions people',
      },
      {
        action: 'open-organizations',
        icon: 'building',
        label: 'Organizations',
        detail: 'Ownership, workspaces, and tenant lifecycle',
        keywords: 'tenant company organization owner',
      },
      {
        action: 'open-projects',
        icon: 'folder',
        label: 'Projects',
        detail: 'Archive, lifecycle, members, and documents',
        keywords: 'project folder archive members',
      },
      {
        action: 'review-pending-access',
        icon: 'access',
        label: 'Pending access',
        detail: 'Invites and seat decisions',
        keywords: 'invite permission seat approve deny',
      },
      {
        action: 'review-disabled-users',
        icon: 'user-disabled',
        label: 'Disabled accounts',
        detail: 'Review globally blocked users',
        keywords: 'disabled blocked account security',
      },
      {
        action: 'review-failed-jobs',
        icon: 'alert-circle',
        label: 'Failed jobs',
        detail: 'Inspect pipeline errors and outputs',
        keywords: 'failed error pipeline export import job',
      },
      {
        action: 'review-trashed-documents',
        icon: 'trash',
        label: 'Document trash',
        detail: 'Restore content across workspaces',
        keywords: 'trash restore deleted document',
      },
      {
        action: 'open-security',
        icon: 'shield',
        label: 'Security controls',
        detail: 'Sessions, rate limits, and Telegram',
        keywords: 'security session authentication telegram 2fa',
      },
      {
        action: 'open-maturity',
        icon: 'chart',
        label: 'Product health',
        detail: 'Capability distance and runtime checks',
        keywords: 'health maturity parity capability evidence',
      },
      {
        action: 'open-coverage',
        icon: 'target',
        label: 'Parity / Coverage',
        detail: 'Managed .fig corpus support and visual evidence',
        keywords: 'corpus fig import parity coverage regression unsupported visual diff evidence',
      },
    ];
    if (state.parityOpsDashboard && state.parityOpsDashboard.isAvailable()) {
      actions.push({
        action: 'open-parity',
        icon: 'target',
        label: 'Parity Ops',
        detail: 'Goals, agents, evidence, and completion gates',
        keywords: 'agent codex goal task workflow parity',
      });
    }
    openModal({
      eyebrow: 'Command palette',
      title: 'Quick action',
      description: 'Search or use the arrow keys to jump directly to a product-owner workflow.',
      wide: true,
      mode: 'command',
      footerNote: '↑↓ Navigate · Enter Open · Esc Close',
      body: `
        <label class="admin-command-search" for="adminQuickActionSearch">
          ${icon('search')}
          <input
            id="adminQuickActionSearch"
            type="search"
            autocomplete="off"
            autofocus
            placeholder="Search users, security, jobs, access…"
            aria-controls="adminQuickActionGrid"
          />
          <kbd>Esc</kbd>
        </label>
        <div id="adminQuickActionGrid" class="admin-quick-grid" aria-label="Available admin actions">
          ${actions.map((entry) => `
            <button
              type="button"
              data-admin-action="${escapeAttribute(entry.action)}"
              data-admin-command-item
              data-command-search="${escapeAttribute(`${entry.label} ${entry.detail} ${entry.keywords}`.toLowerCase())}"
            >
              <span class="admin-quick-icon" aria-hidden="true">${icon(entry.icon)}</span>
              <strong>${escapeHtml(entry.label)}</strong>
              <small>${escapeHtml(entry.detail)}</small>
              <kbd aria-hidden="true">↵</kbd>
            </button>
          `).join('')}
        </div>
        <div id="adminQuickActionEmpty" class="admin-command-empty" hidden>
          ${icon('search')}
          <strong>No matching actions</strong>
          <span>Try a broader term such as user, access, job, or security.</span>
        </div>
        <div class="admin-quick-links">
          <a href="/files/" target="_blank" rel="noopener">Open files app ${icon('external-link')}</a>
          <a href="/design/" target="_blank" rel="noopener">Open design app ${icon('external-link')}</a>
        </div>
      `,
    });
    setupQuickActionPalette();
  }

  function setupQuickActionPalette() {
    const input = el.modalBody.querySelector('#adminQuickActionSearch');
    const grid = el.modalBody.querySelector('#adminQuickActionGrid');
    const empty = el.modalBody.querySelector('#adminQuickActionEmpty');
    if (!input || !grid || !empty) return;
    const items = Array.from(grid.querySelectorAll('[data-admin-command-item]'));
    let activeIndex = 0;

    const visibleItems = () => items.filter((item) => !item.hidden);
    const setActive = (nextIndex, options = {}) => {
      const visible = visibleItems();
      items.forEach((item) => item.classList.remove('is-selected'));
      if (!visible.length) return;
      activeIndex = (nextIndex + visible.length) % visible.length;
      const active = visible[activeIndex];
      active.classList.add('is-selected');
      if (options.focus) active.focus();
      if (options.scroll) active.scrollIntoView({ block: 'nearest' });
    };
    const filter = () => {
      const query = input.value.trim().toLowerCase();
      items.forEach((item) => {
        item.hidden = Boolean(query) && !item.dataset.commandSearch.includes(query);
      });
      const visible = visibleItems();
      empty.hidden = visible.length > 0;
      grid.hidden = visible.length === 0;
      activeIndex = 0;
      setActive(0);
    };

    input.addEventListener('input', filter);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        setActive(activeIndex + direction, { scroll: true });
        return;
      }
      if (event.key === 'Enter') {
        const active = visibleItems()[activeIndex];
        if (!active) return;
        event.preventDefault();
        active.click();
      }
    });
    grid.addEventListener('pointermove', (event) => {
      const item = event.target.closest('[data-admin-command-item]');
      if (!item || item.hidden) return;
      const index = visibleItems().indexOf(item);
      if (index >= 0 && index !== activeIndex) setActive(index);
    });
    grid.addEventListener('focusin', (event) => {
      const item = event.target.closest('[data-admin-command-item]');
      if (!item) return;
      const index = visibleItems().indexOf(item);
      if (index >= 0) setActive(index);
    });
    setActive(0);
    window.setTimeout(() => input.focus(), 0);
  }

  async function openUserDetail(userId) {
    const user = findEntity('users', userId);
    openModal({
      eyebrow: 'User investigation',
      title: user ? user.display_name : 'User details',
      description: user ? user.email : userId,
      wide: true,
      mode: 'detail',
      variant: 'user-detail',
      body: loadingPanel('Loading account footprint and active sessions…'),
    });
    try {
      const detail = await apiJson(`/v1/app-admin/users/${encodeURIComponent(userId)}/detail`, {}, 'Could not load user details.');
      const account = detail.user;
      openModal({
        eyebrow: 'User investigation',
        title: account.display_name || 'Unnamed user',
        description: account.email,
        wide: true,
        mode: 'detail',
        variant: 'user-detail',
        body: `
          <section class="admin-user-hero">
            <span class="admin-avatar admin-avatar--large admin-user-hero-avatar">${escapeHtml(initials(account.display_name || account.email))}</span>
            <div class="admin-user-hero-copy">
              <span class="admin-user-hero-kicker">Product account</span>
              <div class="admin-detail-badges">
                ${badge(account.disabled_at ? 'Disabled' : 'Active', account.disabled_at ? 'danger' : 'online')}
                ${badge(account.totp_enabled_at ? 'TOTP enabled' : 'No TOTP', account.totp_enabled_at ? 'online' : 'view')}
                ${badge(account.phone_verified_at ? 'Phone verified' : 'Phone unverified', account.phone_verified_at ? 'online' : 'view')}
              </div>
              <code>${escapeHtml(account.id)}</code>
            </div>
            <button class="admin-user-copy" type="button" data-admin-action="copy-value" data-value="${escapeAttribute(account.id)}">
              ${icon('copy')}
              <span>Copy user ID</span>
            </button>
          </section>
          <dl class="admin-detail-grid admin-user-stat-grid">
            <div><span class="admin-user-stat-icon">${icon('user')}</span><dt>Role label</dt><dd>${escapeHtml(account.role || 'None')}</dd></div>
            <div><span class="admin-user-stat-icon">${icon('sparkles')}</span><dt>Last seen</dt><dd>${escapeHtml(relativeTime(account.last_seen_at))}</dd></div>
            <div><span class="admin-user-stat-icon">${icon('sessions')}</span><dt>Active sessions</dt><dd>${escapeHtml(formatCount(detail.active_sessions.length))}</dd></div>
            <div><span class="admin-user-stat-icon">${icon('building')}</span><dt>Workspaces</dt><dd>${escapeHtml(formatCount(account.workspace_count))}</dd></div>
            <div><span class="admin-user-stat-icon">${icon('document')}</span><dt>Live documents</dt><dd>${escapeHtml(formatCount(account.document_count))}</dd></div>
            <div><span class="admin-user-stat-icon">${icon('target')}</span><dt>Created</dt><dd>${escapeHtml(formatDate(account.created_at))}</dd></div>
          </dl>
          ${account.disabled_reason ? `<section class="admin-inline-warning"><strong>Disabled reason</strong><p>${escapeHtml(account.disabled_reason)}</p></section>` : ''}
          <section class="admin-user-action-bar">
            <div>
              <span>Account controls</span>
              <strong>Changes are recorded in the owner audit log</strong>
            </div>
            <div class="admin-detail-actions">
              <button class="admin-button admin-button--secondary" type="button" data-admin-action="edit-user" data-id="${escapeAttribute(account.id)}">Edit account</button>
              <button class="admin-button admin-button--secondary" type="button" data-admin-action="revoke-user-sessions" data-id="${escapeAttribute(account.id)}">Revoke sessions</button>
              ${account.disabled_at
                ? `<button class="admin-button admin-button--primary" type="button" data-admin-action="enable-user" data-id="${escapeAttribute(account.id)}">Enable user</button>`
                : `<button class="admin-button admin-button--danger" type="button" data-admin-action="disable-user" data-id="${escapeAttribute(account.id)}">Disable user</button>`}
            </div>
          </section>
          <div class="admin-detail-columns admin-user-detail-columns">
            <section class="admin-detail-section admin-user-list-section admin-user-sessions-section">
              <header class="admin-user-session-header">
                <div><strong>Active sessions</strong><small>Signed-in devices with valid access</small></div>
                <span><i aria-hidden="true"></i>${escapeHtml(formatCount(detail.active_sessions.length))} live</span>
              </header>
              <div class="admin-detail-list">
                ${detail.active_sessions.length ? detail.active_sessions.map((session) => {
                  const agent = describeSessionAgent(session.user_agent);
                  return `
                  <article class="admin-user-session-row" title="${escapeAttribute(session.user_agent || 'Unknown device')}">
                    <span class="admin-user-row-icon">${icon('sessions')}</span>
                    <div class="admin-user-session-copy">
                      <div class="admin-user-session-title">
                        <strong class="admin-user-session-browser">${escapeHtml(agent.browser)}</strong>
                        ${session.is_current ? '<span class="admin-user-session-current">Current</span>' : ''}
                      </div>
                      <small><span class="admin-user-session-platform">${escapeHtml(agent.platform)}</span><i aria-hidden="true"></i><span>${escapeHtml(session.last_seen_ip || 'IP unavailable')}</span></small>
                    </div>
                    <div class="admin-user-session-meta"><strong><span>Started</span> ${escapeHtml(relativeTime(session.created_at))}</strong><small>Expires ${escapeHtml(formatDate(session.expires_at))}</small></div>
                  </article>
                `;
                }).join('') : '<div class="admin-empty-state admin-empty-state--small"><strong>No active sessions</strong></div>'}
              </div>
            </section>
            <div class="admin-user-side-stack">
              <section class="admin-detail-section admin-user-list-section admin-user-workspaces-section">
                <header class="admin-user-workspaces-header">
                  <div><strong>Workspace memberships</strong><small>Access roles across this account</small></div>
                  <span>${icon('building')}${escapeHtml(formatCount(detail.workspaces.length))} ${detail.workspaces.length === 1 ? 'workspace' : 'workspaces'}</span>
                </header>
                <div class="admin-detail-list">
                  ${detail.workspaces.length ? detail.workspaces.map((workspace) => `
                    <button class="admin-user-workspace-row${workspace.deleted_at ? ' is-deleted' : ''}" type="button" data-admin-action="open-workspace-by-id" data-id="${escapeAttribute(workspace.id)}" aria-label="Inspect workspace ${escapeAttribute(workspace.name)}">
                      <span class="admin-user-row-icon">${icon('building')}</span>
                      <span class="admin-user-row-copy admin-user-workspace-copy">
                        <strong title="${escapeAttribute(workspace.name)}">${escapeHtml(workspace.name)}</strong>
                        <small><span class="admin-user-workspace-role">${escapeHtml(humanize(workspace.role))}</span><span class="admin-user-workspace-plan">${escapeHtml(humanize(workspace.plan))} plan</span></small>
                      </span>
                      <span class="admin-user-workspace-aside">${badge(workspace.deleted_at ? 'Deleted' : 'Active', workspace.deleted_at ? 'danger' : 'online')}<i aria-hidden="true">${icon('arrow-right')}</i></span>
                    </button>
                  `).join('') : '<div class="admin-empty-state admin-empty-state--small"><strong>No workspace memberships</strong></div>'}
                </div>
              </section>
              <section class="admin-detail-section admin-user-documents-section">
                <header class="admin-user-documents-header">
                  <div><strong>Recent documents</strong><small>Recently edited across this account</small></div>
                  <span>${icon('document')}${escapeHtml(formatCount(detail.recent_documents.length))} files</span>
                </header>
                <div class="admin-detail-list admin-detail-list--documents">
                  ${detail.recent_documents.length ? detail.recent_documents.map((document) => `
                    <article class="admin-user-document-row${document.deleted_at ? ' is-deleted' : ''}">
                      ${documentThumbnail(document)}
                      <div class="admin-user-row-copy admin-user-document-copy">
                        <strong title="${escapeAttribute(document.name)}">${escapeHtml(document.name)}</strong>
                        <small><span class="admin-user-document-kind${document.deleted_at ? ' is-deleted' : ''}">${escapeHtml(document.deleted_at ? 'Deleted' : humanize(document.kind))}</span><span class="admin-user-document-workspace">${escapeHtml(document.workspace_name)}</span></small>
                      </div>
                      <div class="admin-user-document-aside">
                        <div class="admin-row-actions">
                          <button class="admin-user-document-action" type="button" data-admin-action="open-document-by-id" data-id="${escapeAttribute(document.id)}" aria-label="Inspect ${escapeAttribute(document.name)}" title="Inspect document">${icon('eye')}</button>
                          ${document.deleted_at ? '' : `<a class="admin-user-document-action admin-user-document-action--open" href="${escapeAttribute(documentUrl(document))}" target="_blank" rel="noopener" aria-label="Open ${escapeAttribute(document.name)}" title="Open document">${icon('external-link')}</a>`}
                        </div>
                        <small>Edited ${escapeHtml(relativeTime(document.updated_at))}</small>
                      </div>
                    </article>
                  `).join('') : '<div class="admin-empty-state admin-empty-state--small"><strong>No recent documents</strong></div>'}
                </div>
              </section>
            </div>
          </div>
        `,
      });
    } catch (error) {
      openModal({
        eyebrow: 'User investigation',
        title: 'Could not load user',
        description: userId,
        body: `<section class="admin-inline-warning"><strong>Request failed</strong><p>${escapeHtml(error.message)}</p></section>`,
      });
    }
  }

  function openEditUser(userId) {
    const user = findEntity('users', userId);
    if (!user) return;
    openModal({
      eyebrow: 'Account mutation',
      title: 'Edit user',
      description: user.email,
      submitLabel: 'Save user',
      body: `
        ${modalField('Display name', 'display_name', user.display_name || '', { required: true, maxLength: 80 })}
        ${modalField('Internal role label', 'role', user.role || '', {
          maxLength: 80,
          help: 'A product profile label. This does not grant workspace permissions.',
        })}
      `,
      onSubmit: async (formData) => {
        const payload = {
          display_name: String(formData.get('display_name') || '').trim(),
          role: String(formData.get('role') || '').trim(),
        };
        await apiJson(`/v1/app-admin/users/${encodeURIComponent(user.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }, 'User update failed.');
        await refreshAfterMutation('users', `Updated ${user.email}.`);
      },
    });
  }

  function openDisableUser(userId) {
    const user = findEntity('users', userId);
    if (!user) return;
    openModal({
      eyebrow: 'Global account control',
      title: 'Disable user',
      description: `${user.display_name} · ${user.email}`,
      submitLabel: 'Disable user',
      tone: 'danger',
      body: `
        ${confirmationBody(
          'The account will be blocked across the product and its active application sessions will be revoked.',
          user.email,
          { danger: true, heading: 'This affects every workspace' },
        )}
      `,
      onSubmit: async (formData) => {
        const confirmation = String(formData.get('confirmation') || '').trim();
        if (confirmation !== user.email) throw new Error(`Type ${user.email} exactly.`);
        const reason = String(formData.get('note') || '').trim();
        if (!reason) throw new Error('A disabled reason is required.');
        await apiJson(`/v1/app-admin/users/${encodeURIComponent(user.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ disabled: true, disabled_reason: reason }),
        }, 'Could not disable the user.');
        await refreshAfterMutation('users', `Disabled ${user.email}.`, { security: true });
      },
    });
  }

  function openEnableUser(userId) {
    const user = findEntity('users', userId);
    if (!user) return;
    openModal({
      eyebrow: 'Global account control',
      title: 'Enable user',
      description: `${user.display_name} · ${user.email}`,
      submitLabel: 'Enable user',
      body: confirmationBody(
        'The account can authenticate again. Previously revoked sessions are not recreated.',
        'ENABLE',
        { note: false, heading: 'Restore product access' },
      ),
      onSubmit: async (formData) => {
        if (String(formData.get('confirmation') || '').trim() !== 'ENABLE') {
          throw new Error('Type ENABLE exactly.');
        }
        await apiJson(`/v1/app-admin/users/${encodeURIComponent(user.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ disabled: false }),
        }, 'Could not enable the user.');
        await refreshAfterMutation('users', `Enabled ${user.email}.`);
      },
    });
  }

  function openRevokeUserSessions(userId) {
    const user = findEntity('users', userId);
    if (!user) return;
    openModal({
      eyebrow: 'Session control',
      title: 'Revoke user sessions',
      description: `${user.display_name} · ${user.email}`,
      submitLabel: 'Revoke sessions',
      tone: 'danger',
      body: confirmationBody(
        'Every active application session for this one user will be invalidated. Account access and credentials remain unchanged.',
        user.email,
        { danger: true, note: false, heading: 'Narrow account sign-out' },
      ),
      onSubmit: async (formData) => {
        if (String(formData.get('confirmation') || '').trim() !== user.email) {
          throw new Error(`Type ${user.email} exactly.`);
        }
        const result = await apiJson(`/v1/app-admin/users/${encodeURIComponent(user.id)}/revoke-sessions`, {
          method: 'POST',
        }, 'Could not revoke user sessions.');
        await refreshAfterMutation('users', result.message || `Revoked sessions for ${user.email}.`, { security: true });
      },
    });
  }

  async function openOrganizationDetail(organizationId) {
    const organization = findEntity('organizations', organizationId);
    openModal({
      eyebrow: 'Organization investigation',
      title: organization ? organization.name : 'Organization details',
      description: organization ? `/${organization.slug} · Tenant ownership and operating footprint` : organizationId,
      wide: true,
      mode: 'detail',
      variant: 'organization-detail',
      body: loadingPanel('Loading organization membership and workspaces…'),
    });
    try {
      const detail = await apiJson(
        `/v1/app-admin/organizations/${encodeURIComponent(organizationId)}/detail`,
        {},
        'Could not load organization details.',
      );
      const record = detail.organization;
      const members = Array.isArray(detail.members) ? detail.members : [];
      const workspaces = Array.isArray(detail.workspaces) ? detail.workspaces : [];
      const activeMembers = members.filter((member) => !member.disabled_at);
      const disabledMembers = members.filter((member) => member.disabled_at);
      const privilegedMembers = members.filter((member) => ['owner', 'admin'].includes(String(member.role || '').toLowerCase()));
      const activeWorkspaces = workspaces.filter((workspace) => !workspace.deleted_at);
      const updatedReference = record.deleted_at || record.updated_at || record.created_at;
      const lifecycleLabel = record.deleted_at ? 'Visibility paused' : 'Operational';
      const lifecycleSummary = record.deleted_at
        ? 'The tenant is hidden, while member relationships and workspace content remain preserved for restoration.'
        : 'The tenant is visible and its attached workspace hierarchy remains available across the product.';
      openModal({
        eyebrow: 'Organization investigation',
        title: record.name,
        description: `/${record.slug} · Tenant ownership and operating footprint`,
        wide: true,
        mode: 'detail',
        variant: 'organization-detail',
        body: `
          <section class="admin-organization-hero${record.deleted_at ? ' is-deleted' : ''}">
            <span class="admin-organization-hero-mark" aria-hidden="true">
              ${escapeHtml(initials(record.name))}
              <i>${icon('building')}</i>
            </span>
            <div class="admin-organization-hero-identity">
              <div class="admin-detail-badges">
                ${badge(record.deleted_at ? 'Deleted' : 'Active', record.deleted_at ? 'danger' : 'online')}
                ${badge('Organization', 'view')}
                ${badge(`${formatCount(record.workspace_count)} workspaces`, record.workspace_count ? 'online' : 'view')}
              </div>
              <p>Owned by <strong>${escapeHtml(record.owner_display_name || 'Unknown owner')}</strong> · ${escapeHtml(record.owner_email || 'No owner email')}</p>
              <div class="admin-organization-id-row">
                <code>${escapeHtml(record.id)}</code>
                <button type="button" data-admin-action="copy-value" data-value="${escapeAttribute(record.id)}" aria-label="Copy organization ID" title="Copy organization ID">${icon('copy')}</button>
              </div>
            </div>
            <div class="admin-organization-hero-updated">
              <span>${record.deleted_at ? 'Lifecycle changed' : 'Last updated'}</span>
              <strong>${escapeHtml(relativeTime(updatedReference))}</strong>
              <small>${escapeHtml(formatDate(updatedReference))}</small>
            </div>
          </section>
          <section class="admin-organization-command-bar">
            <div>
              <span>Tenant controls</span>
              <strong>Ownership and lifecycle changes are recorded in the owner audit log</strong>
            </div>
            <div class="admin-organization-command-actions">
              <button class="admin-button admin-button--secondary" type="button" data-admin-action="organization-owner" data-id="${escapeAttribute(record.owner_user_id)}">${icon('user')}<span>Owner</span></button>
              <button class="admin-button admin-button--secondary" type="button" data-admin-action="organization-workspaces" data-id="${escapeAttribute(record.id)}">${icon('building')}<span>Workspaces</span></button>
              <button class="admin-button admin-button--secondary" type="button" data-admin-action="edit-organization" data-id="${escapeAttribute(record.id)}">${icon('edit')}<span>Edit</span></button>
              ${record.deleted_at
                ? `<button class="admin-button admin-button--primary" type="button" data-admin-action="restore-organization" data-id="${escapeAttribute(record.id)}">${icon('check')}<span>Restore</span></button>`
                : `<button class="admin-button admin-button--danger" type="button" data-admin-action="delete-organization" data-id="${escapeAttribute(record.id)}">${icon('trash')}<span>Delete</span></button>`}
            </div>
          </section>
          <div class="admin-organization-investigation-grid">
            <main>
              <section class="admin-organization-overview-section">
                <header><div><strong>Tenant overview</strong><small>Membership, access, and content footprint</small></div><span>${escapeHtml(record.deleted_at ? 'Preserved' : 'Live')}</span></header>
                <dl class="admin-organization-stat-grid">
                  <div><span>${icon('user')}</span><dt>Members</dt><dd>${escapeHtml(formatCount(record.member_count))}<small>${escapeHtml(formatCount(activeMembers.length))} active</small></dd></div>
                  <div><span>${icon('shield')}</span><dt>Privileged roles</dt><dd>${escapeHtml(formatCount(record.admin_count))}<small>Owner + admin</small></dd></div>
                  <div><span>${icon('building')}</span><dt>Workspaces</dt><dd>${escapeHtml(formatCount(record.workspace_count))}<small>${escapeHtml(formatCount(activeWorkspaces.length))} active</small></dd></div>
                  <div><span>${icon('folder')}</span><dt>Content</dt><dd>${escapeHtml(formatCount(record.project_count))}<small>${escapeHtml(formatCount(record.document_count))} live documents</small></dd></div>
                </dl>
              </section>
              <section class="admin-organization-members-section">
                <header><div><strong>Organization members</strong><small>Tenant-level access and administrative authority</small></div><span>${escapeHtml(formatCount(members.length))} total</span></header>
                <div class="admin-organization-member-list">
                  ${members.length ? members.map((member) => `
                    <button class="admin-organization-member-row${member.disabled_at ? ' is-disabled' : ''}" type="button" data-admin-action="organization-member-user" data-id="${escapeAttribute(member.user_id)}" aria-label="Inspect member ${escapeAttribute(member.display_name || member.email)}">
                      <span class="admin-organization-member-avatar">${escapeHtml(initials(member.display_name || member.email))}</span>
                      <span class="admin-organization-member-copy">
                        <strong>${escapeHtml(member.display_name || member.email)}</strong>
                        <small>${escapeHtml(member.email)}<i></i>Joined ${escapeHtml(relativeTime(member.added_at))}</small>
                      </span>
                      <span class="admin-organization-member-aside">
                        <small>${escapeHtml(member.disabled_at ? 'Access disabled' : 'Tenant access')}</small>
                        ${badge(humanize(member.role), member.disabled_at ? 'danger' : member.role === 'owner' ? 'online' : 'view')}
                        <i aria-hidden="true">${icon('arrow-right')}</i>
                      </span>
                    </button>
                  `).join('') : `
                    <div class="admin-organization-empty-state">
                      <span>${icon('user')}</span><div><strong>No organization members</strong><small>No tenant-level relationships were returned.</small></div>
                    </div>
                  `}
                </div>
              </section>
              <section class="admin-organization-workspaces-section">
                <header><div><strong>Attached workspaces</strong><small>Product areas governed by this tenant</small></div><span>${escapeHtml(formatCount(workspaces.length))} attached</span></header>
                <div class="admin-organization-workspace-list">
                  ${workspaces.length ? workspaces.map((workspace) => `
                    <button class="admin-organization-workspace-row${workspace.deleted_at ? ' is-deleted' : ''}" type="button" data-admin-action="open-workspace-by-id" data-id="${escapeAttribute(workspace.id)}" aria-label="Inspect workspace ${escapeAttribute(workspace.name)}">
                      <span class="admin-organization-workspace-icon">${icon('building')}</span>
                      <span class="admin-organization-workspace-copy">
                        <strong>${escapeHtml(workspace.name)}</strong>
                        <small><span>${escapeHtml(humanize(workspace.plan))}</span><i></i>${escapeHtml(formatCount(workspace.member_count))} members · ${escapeHtml(formatCount(workspace.document_count))} documents</small>
                      </span>
                      <span class="admin-organization-workspace-aside">
                        ${badge(workspace.deleted_at ? 'Deleted' : `${formatCount(workspace.project_count)} projects`, workspace.deleted_at ? 'danger' : 'view')}
                        <i aria-hidden="true">${icon('arrow-right')}</i>
                      </span>
                    </button>
                  `).join('') : `
                    <div class="admin-organization-empty-state">
                      <span>${icon('building')}</span><div><strong>No attached workspaces</strong><small>This organization currently has no workspace footprint.</small></div>
                    </div>
                  `}
                </div>
              </section>
            </main>
            <aside>
              <section class="admin-organization-health-card${record.deleted_at ? ' is-deleted' : ''}">
                <header><div><span>Tenant state</span><strong>${escapeHtml(lifecycleLabel)}</strong></div><i aria-hidden="true"></i></header>
                <dl>
                  <div><dt>Active members</dt><dd>${escapeHtml(formatCount(activeMembers.length))}</dd></div>
                  <div><dt>Privileged</dt><dd>${escapeHtml(formatCount(privilegedMembers.length))}</dd></div>
                  <div><dt>Disabled</dt><dd>${escapeHtml(formatCount(disabledMembers.length))}</dd></div>
                </dl>
                <p>${escapeHtml(lifecycleSummary)}</p>
              </section>
              <button class="admin-organization-owner-card" type="button" data-admin-action="organization-owner" data-id="${escapeAttribute(record.owner_user_id)}" aria-label="Inspect organization owner ${escapeAttribute(record.owner_display_name || record.owner_email)}">
                <span class="admin-organization-owner-avatar">${escapeHtml(initials(record.owner_display_name || record.owner_email))}</span>
                <span><small>Organization owner</small><strong>${escapeHtml(record.owner_display_name || 'Unknown owner')}</strong><code>${escapeHtml(record.owner_email || record.owner_user_id)}</code></span>
                <i aria-hidden="true">${icon('arrow-right')}</i>
              </button>
              <section class="admin-organization-timeline-section">
                <header><div><strong>Tenant timeline</strong><small>Identity and lifecycle activity</small></div></header>
                <dl>
                  <div><span>${icon('plus')}</span><dt>Created</dt><dd><strong>${escapeHtml(relativeTime(record.created_at))}</strong><small>${escapeHtml(formatDate(record.created_at))}</small></dd></div>
                  <div><span>${icon('sparkles')}</span><dt>Updated</dt><dd><strong>${escapeHtml(relativeTime(record.updated_at))}</strong><small>${escapeHtml(formatDate(record.updated_at))}</small></dd></div>
                  ${record.deleted_at ? `<div class="is-danger"><span>${icon('trash')}</span><dt>Deleted</dt><dd><strong>${escapeHtml(relativeTime(record.deleted_at))}</strong><small>${escapeHtml(formatDate(record.deleted_at))}</small></dd></div>` : ''}
                </dl>
              </section>
            </aside>
          </div>
        `,
      });
    } catch (error) {
      openModal({
        eyebrow: 'Organization investigation',
        title: 'Could not load organization',
        description: organizationId,
        variant: 'organization-detail',
        body: `<section class="admin-inline-warning"><strong>Request failed</strong><p>${escapeHtml(error.message)}</p></section>`,
      });
    }
  }

  function openEditOrganization(organizationId) {
    const organization = findEntity('organizations', organizationId);
    if (!organization) return;
    openModal({
      eyebrow: 'Organization mutation',
      title: 'Edit organization',
      description: `Update the product-wide identity for ${organization.name}`,
      submitLabel: 'Save organization',
      variant: 'organization-form',
      footerNote: 'The change is recorded in the owner audit log.',
      body: `
        ${organizationNestedContext(organization, 'Editing tenant identity')}
        <section class="admin-organization-form-panel">
          <header><div><strong>Organization identity</strong><small>Name and slug update across admin directories and product surfaces</small></div><span>Required</span></header>
          <div>
            <div class="admin-organization-identity-fields">
              ${modalField('Organization name', 'name', organization.name, { required: true, autofocus: true, maxLength: 80 })}
              ${modalField('Slug', 'slug', organization.slug, {
                required: true,
                maxLength: 60,
                help: 'Lowercase letters, numbers, hyphens, and underscores only.',
              })}
            </div>
            ${modalField('Operator note', 'note', '', {
              textarea: true,
              maxLength: 500,
              placeholder: 'Why is this organization changing?',
              help: 'Optional context stored with the owner audit entry.',
            })}
          </div>
        </section>
      `,
      onSubmit: async (formData) => {
        await apiJson(`/v1/app-admin/organizations/${encodeURIComponent(organization.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: String(formData.get('name') || '').trim(),
            slug: String(formData.get('slug') || '').trim(),
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, 'Organization update failed.');
        await refreshAfterMutation('organizations', `Updated ${organization.name}.`);
      },
    });
  }

  function openOrganizationLifecycle(organizationId, restoring) {
    const organization = findEntity('organizations', organizationId);
    if (!organization) return;
    const phrase = restoring ? 'RESTORE' : organization.name;
    openModal({
      eyebrow: 'Organization lifecycle',
      title: restoring ? 'Restore organization' : 'Delete organization',
      description: `${organization.name} · /${organization.slug}`,
      submitLabel: restoring ? 'Restore organization' : 'Delete organization',
      tone: restoring ? '' : 'danger',
      variant: 'organization-lifecycle',
      footerNote: restoring ? 'Existing members and workspace relationships are retained.' : 'This is a reversible soft delete.',
      body: `
        ${organizationNestedContext(organization, restoring ? 'Restoring tenant visibility' : 'Changing tenant lifecycle')}
        <section class="admin-organization-lifecycle-impact">
          <header><div><strong>${restoring ? 'Restore operating access' : 'Review tenant impact'}</strong><small>${restoring ? 'The preserved tenant hierarchy becomes visible again' : 'Visibility changes without destroying attached content'}</small></div><span>${restoring ? 'Reversible state' : 'Soft delete'}</span></header>
          <div class="admin-organization-impact-grid">
            <article><span>${icon('user')}</span><div><strong>Membership preserved</strong><small>${escapeHtml(formatCount(organization.member_count))} tenant relationships remain attached.</small></div></article>
            <article><span>${icon('building')}</span><div><strong>Workspaces preserved</strong><small>${escapeHtml(formatCount(organization.workspace_count))} workspace relationships remain intact.</small></div></article>
            <article><span>${icon('shield')}</span><div><strong>Audit recorded</strong><small>The operator note is stored with this lifecycle event.</small></div></article>
          </div>
        </section>
        <section class="admin-organization-confirmation-panel">
          ${confirmationBody(
            restoring
              ? 'The organization becomes visible again with its existing owner, members, and attached workspaces.'
              : 'This soft-deletes the organization. Attached workspaces and their content remain intact for review and restoration.',
            phrase,
            {
              danger: !restoring,
              heading: restoring ? 'Restore tenant visibility' : 'Soft-delete this organization',
            },
          )}
        </section>
      `,
      onSubmit: async (formData) => {
        if (String(formData.get('confirmation') || '').trim() !== phrase) {
          throw new Error(`Type ${phrase} exactly.`);
        }
        await apiJson(`/v1/app-admin/organizations/${encodeURIComponent(organization.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            deleted: !restoring,
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, restoring ? 'Organization restore failed.' : 'Organization deletion failed.');
        await refreshAfterMutation(
          'organizations',
          restoring ? `Restored ${organization.name}.` : `Deleted ${organization.name}.`,
        );
      },
    });
  }

  function openWorkspaceDetail(workspaceId) {
    const workspace = findEntity('workspaces', workspaceId);
    if (!workspace) return;
    const memberCount = Number(workspace.member_count || 0);
    const ownerCount = Number(workspace.owner_count || 0);
    const projectCount = Number(workspace.project_count || 0);
    const liveDocumentCount = Number(workspace.document_count || 0);
    const trashedDocumentCount = Number(workspace.trashed_document_count || 0);
    const documentTotal = liveDocumentCount + trashedDocumentCount;
    const liveDocumentPercent = documentTotal ? Math.round((liveDocumentCount / documentTotal) * 100) : 100;
    const updatedReference = workspace.deleted_at || workspace.updated_at || workspace.created_at;
    const statusLabel = workspace.deleted_at ? 'Visibility paused' : 'Operational';
    const relationshipLabel = workspace.organization_id ? 'Organization tenant' : 'Independent tenant';
    const planDescriptions = {
      free: 'Core collaboration',
      starter: 'Growing team',
      professional: 'Professional operations',
      team: 'Scaled collaboration',
      enterprise: 'Enterprise governance',
    };
    const planDescription = planDescriptions[String(workspace.plan || '').toLowerCase()] || 'Workspace subscription';
    openModal({
      eyebrow: 'Workspace investigation',
      title: workspace.name,
      description: `${relationshipLabel} · ${humanize(workspace.plan)} plan · Content and access footprint`,
      wide: true,
      mode: 'detail',
      variant: 'workspace-detail',
      body: `
        <section class="admin-workspace-hero${workspace.deleted_at ? ' is-deleted' : ''}">
          <span class="admin-workspace-hero-mark" aria-hidden="true">
            ${escapeHtml(initials(workspace.name))}
            <i>${icon('building')}</i>
          </span>
          <div class="admin-workspace-hero-identity">
            <div class="admin-detail-badges">
              ${badge(workspace.deleted_at ? 'Deleted' : 'Active', workspace.deleted_at ? 'danger' : 'online')}
              ${badge(humanize(workspace.plan), 'view')}
              ${badge(workspace.organization_id ? 'Organization linked' : 'Independent', workspace.organization_id ? 'online' : 'view')}
            </div>
            <p>${workspace.organization_id
              ? `Governed by organization <strong>${escapeHtml(workspace.organization_id)}</strong>`
              : 'Operates as an <strong>independent product tenant</strong> with no parent organization.'}</p>
            <div class="admin-workspace-id-row">
              <code>${escapeHtml(workspace.id)}</code>
              <button type="button" data-admin-action="copy-value" data-value="${escapeAttribute(workspace.id)}" aria-label="Copy workspace ID" title="Copy workspace ID">${icon('copy')}</button>
            </div>
          </div>
          <div class="admin-workspace-hero-updated">
            <span>${workspace.deleted_at ? 'Lifecycle changed' : 'Last updated'}</span>
            <strong>${escapeHtml(relativeTime(updatedReference))}</strong>
            <small>${escapeHtml(formatDate(updatedReference))}</small>
          </div>
        </section>
        <section class="admin-workspace-command-bar">
          <div>
            <span>Workspace controls</span>
            <strong>Plan and lifecycle changes are recorded in the owner audit log</strong>
          </div>
          <div class="admin-workspace-command-actions">
            <button class="admin-button admin-button--secondary" type="button" data-admin-action="workspace-access" data-id="${escapeAttribute(workspace.id)}">${icon('shield')}<span>Access</span></button>
            ${workspace.organization_id ? `<button class="admin-button admin-button--secondary" type="button" data-admin-action="workspace-organization" data-id="${escapeAttribute(workspace.organization_id)}">${icon('building')}<span>Organization</span></button>` : ''}
            <button class="admin-button admin-button--secondary" type="button" data-admin-action="edit-workspace" data-id="${escapeAttribute(workspace.id)}">${icon('edit')}<span>Edit</span></button>
            ${workspace.deleted_at
              ? `<button class="admin-button admin-button--primary" type="button" data-admin-action="restore-workspace" data-id="${escapeAttribute(workspace.id)}">${icon('check')}<span>Restore</span></button>`
              : `<button class="admin-button admin-button--danger" type="button" data-admin-action="delete-workspace" data-id="${escapeAttribute(workspace.id)}">${icon('trash')}<span>Delete</span></button>`}
          </div>
        </section>
        <div class="admin-workspace-investigation-grid">
          <main>
            <section class="admin-workspace-overview-section">
              <header><div><strong>Operating footprint</strong><small>People, projects, and content attached to this workspace</small></div><span>${escapeHtml(workspace.deleted_at ? 'Preserved' : 'Live')}</span></header>
              <dl class="admin-workspace-stat-grid">
                <div><span>${icon('user')}</span><dt>Members</dt><dd>${escapeHtml(formatCount(memberCount))}<small>${escapeHtml(formatCount(ownerCount))} ${ownerCount === 1 ? 'owner' : 'owners'}</small></dd></div>
                <div><span>${icon('folder')}</span><dt>Projects</dt><dd>${escapeHtml(formatCount(projectCount))}<small>Product areas</small></dd></div>
                <div><span>${icon('document')}</span><dt>Live documents</dt><dd>${escapeHtml(formatCount(liveDocumentCount))}<small>${escapeHtml(formatCount(documentTotal))} total records</small></dd></div>
                <div><span>${icon('trash')}</span><dt>In trash</dt><dd>${escapeHtml(formatCount(trashedDocumentCount))}<small>Recoverable content</small></dd></div>
              </dl>
            </section>
            <section class="admin-workspace-routes-section">
              <header><div><strong>Content routes</strong><small>Move directly into workspace-scoped operational views</small></div><span>${escapeHtml(formatCount(projectCount + documentTotal))} records</span></header>
              <div class="admin-workspace-route-grid">
                <button type="button" data-admin-action="workspace-documents" data-id="${escapeAttribute(workspace.id)}">
                  <span>${icon('document')}</span><div><strong>Documents</strong><small>${escapeHtml(formatCount(liveDocumentCount))} live · ${escapeHtml(formatCount(trashedDocumentCount))} in trash</small></div><i>${icon('arrow-right')}</i>
                </button>
                <button type="button" data-admin-action="workspace-projects" data-id="${escapeAttribute(workspace.id)}">
                  <span>${icon('folder')}</span><div><strong>Projects</strong><small>${escapeHtml(formatCount(projectCount))} attached product areas</small></div><i>${icon('arrow-right')}</i>
                </button>
                <button type="button" data-admin-action="workspace-jobs" data-id="${escapeAttribute(workspace.id)}">
                  <span>${icon('chart')}</span><div><strong>Jobs</strong><small>Imports, exports, and thumbnail work</small></div><i>${icon('arrow-right')}</i>
                </button>
              </div>
            </section>
            <section class="admin-workspace-tenancy-section">
              <header><div><strong>Access &amp; tenancy</strong><small>Workspace authority and its place in the tenant hierarchy</small></div></header>
              <div class="admin-workspace-tenancy-grid">
                <button type="button" data-admin-action="workspace-access" data-id="${escapeAttribute(workspace.id)}">
                  <span>${icon('shield')}</span><div><strong>Review workspace access</strong><small>Inspect invitations and seat requests scoped to this workspace.</small></div><i>${icon('arrow-right')}</i>
                </button>
                ${workspace.organization_id ? `
                  <button type="button" data-admin-action="workspace-organization" data-id="${escapeAttribute(workspace.organization_id)}">
                    <span>${icon('building')}</span><div><strong>Organization relationship</strong><small><code>${escapeHtml(workspace.organization_id)}</code></small></div><i>${icon('arrow-right')}</i>
                  </button>
                ` : `
                  <article>
                    <span>${icon('building')}</span><div><strong>Independent workspace</strong><small>No parent organization governs this workspace.</small></div><em>Direct tenant</em>
                  </article>
                `}
              </div>
            </section>
          </main>
          <aside>
            <section class="admin-workspace-health-card${workspace.deleted_at ? ' is-deleted' : ''}">
              <header><div><span>Workspace state</span><strong>${escapeHtml(statusLabel)}</strong></div><i aria-hidden="true"></i></header>
              <div class="admin-workspace-health-meter" style="--workspace-health:${escapeAttribute(liveDocumentPercent)}%"><span></span></div>
              <dl>
                <div><dt>Live content</dt><dd>${escapeHtml(formatCount(liveDocumentPercent))}%</dd></div>
                <div><dt>Owner coverage</dt><dd>${ownerCount ? 'Covered' : 'Missing'}</dd></div>
                <div><dt>Trash</dt><dd>${escapeHtml(formatCount(trashedDocumentCount))}</dd></div>
              </dl>
              <p>${workspace.deleted_at
                ? 'The workspace is hidden, while projects, content, and access relationships remain preserved for restoration.'
                : ownerCount
                  ? 'The workspace is visible, has owner coverage, and its content routes remain operational.'
                  : 'The workspace is active, but no owner relationship is currently reported.'}</p>
            </section>
            <section class="admin-workspace-plan-card">
              <header><span>${icon('sparkles')}</span><div><small>Current plan</small><strong>${escapeHtml(humanize(workspace.plan))}</strong></div></header>
              <p>${escapeHtml(planDescription)}</p>
              <dl><div><dt>Tenancy</dt><dd>${escapeHtml(relationshipLabel)}</dd></div><div><dt>Member scope</dt><dd>${escapeHtml(formatCount(memberCount))} seats</dd></div></dl>
            </section>
            <section class="admin-workspace-timeline-section">
              <header><div><strong>Workspace timeline</strong><small>Identity and lifecycle activity</small></div></header>
              <dl>
                <div><span>${icon('plus')}</span><dt>Created</dt><dd><strong>${escapeHtml(relativeTime(workspace.created_at))}</strong><small>${escapeHtml(formatDate(workspace.created_at))}</small></dd></div>
                <div><span>${icon('sparkles')}</span><dt>Updated</dt><dd><strong>${escapeHtml(relativeTime(workspace.updated_at))}</strong><small>${escapeHtml(formatDate(workspace.updated_at))}</small></dd></div>
                ${workspace.deleted_at ? `<div class="is-danger"><span>${icon('trash')}</span><dt>Deleted</dt><dd><strong>${escapeHtml(relativeTime(workspace.deleted_at))}</strong><small>${escapeHtml(formatDate(workspace.deleted_at))}</small></dd></div>` : ''}
              </dl>
            </section>
          </aside>
        </div>
      `,
    });
  }

  function openEditWorkspace(workspaceId) {
    const workspace = findEntity('workspaces', workspaceId);
    if (!workspace) return;
    openModal({
      eyebrow: 'Workspace mutation',
      title: 'Edit workspace',
      description: `Update the identity and operating plan for ${workspace.name}`,
      submitLabel: 'Save workspace',
      variant: 'workspace-form',
      footerNote: 'The change is recorded in the owner audit log.',
      body: `
        ${workspaceNestedContext(workspace, 'Editing workspace identity')}
        <section class="admin-workspace-form-panel">
          <header><div><strong>Workspace identity &amp; plan</strong><small>Name and subscription tier update across product surfaces</small></div><span>Required</span></header>
          <div>
            <div class="admin-workspace-identity-fields">
              ${modalField('Workspace name', 'name', workspace.name, { required: true, autofocus: true, maxLength: 120 })}
              ${modalSelect('Plan', 'plan', workspace.plan, WORKSPACE_PLANS)}
            </div>
            ${modalField('Operator note', 'note', '', {
              textarea: true,
              maxLength: 500,
              placeholder: 'Why is this workspace changing?',
              help: 'Optional context stored with the owner audit entry.',
            })}
          </div>
        </section>
      `,
      onSubmit: async (formData) => {
        await apiJson(`/v1/app-admin/workspaces/${encodeURIComponent(workspace.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: String(formData.get('name') || '').trim(),
            plan: String(formData.get('plan') || '').trim(),
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, 'Workspace update failed.');
        await refreshAfterMutation('workspaces', `Updated ${workspace.name}.`);
      },
    });
  }

  function openWorkspaceDeletion(workspaceId, restoring) {
    const workspace = findEntity('workspaces', workspaceId);
    if (!workspace) return;
    const phrase = restoring ? 'RESTORE' : workspace.name;
    openModal({
      eyebrow: 'Workspace lifecycle',
      title: restoring ? 'Restore workspace' : 'Delete workspace',
      description: workspace.name,
      submitLabel: restoring ? 'Restore workspace' : 'Delete workspace',
      tone: restoring ? '' : 'danger',
      variant: 'workspace-lifecycle',
      footerNote: restoring ? 'Existing members, projects, and documents are retained.' : 'This is a reversible soft delete.',
      body: `
        ${workspaceNestedContext(workspace, restoring ? 'Restoring workspace visibility' : 'Changing workspace lifecycle')}
        <section class="admin-workspace-lifecycle-impact">
          <header><div><strong>${restoring ? 'Restore operating access' : 'Review workspace impact'}</strong><small>${restoring ? 'The preserved workspace footprint becomes visible again' : 'Visibility changes without destroying content or access records'}</small></div><span>${restoring ? 'Reversible state' : 'Soft delete'}</span></header>
          <div class="admin-workspace-impact-grid">
            <article><span>${icon('folder')}</span><div><strong>Projects preserved</strong><small>${escapeHtml(formatCount(workspace.project_count))} project relationships remain intact.</small></div></article>
            <article><span>${icon('document')}</span><div><strong>Documents preserved</strong><small>${escapeHtml(formatCount(Number(workspace.document_count || 0) + Number(workspace.trashed_document_count || 0)))} content records remain recoverable.</small></div></article>
            <article><span>${icon('shield')}</span><div><strong>Access retained</strong><small>${escapeHtml(formatCount(workspace.member_count))} member relationships and audit history remain attached.</small></div></article>
          </div>
        </section>
        <section class="admin-workspace-confirmation-panel">
          ${confirmationBody(
            restoring
              ? 'The workspace becomes visible again with its existing members, projects, documents, and plan.'
              : 'This soft-deletes the workspace. Projects, documents, and membership remain intact for review and restoration.',
            phrase,
            {
              danger: !restoring,
              heading: restoring ? 'Restore workspace visibility' : 'Soft-delete this workspace',
            },
          )}
        </section>
      `,
      onSubmit: async (formData) => {
        if (String(formData.get('confirmation') || '').trim() !== phrase) {
          throw new Error(`Type ${phrase} exactly.`);
        }
        await apiJson(`/v1/app-admin/workspaces/${encodeURIComponent(workspace.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            deleted: !restoring,
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, restoring ? 'Workspace restore failed.' : 'Workspace deletion failed.');
        await refreshAfterMutation('workspaces', restoring ? `Restored ${workspace.name}.` : `Deleted ${workspace.name}.`);
      },
    });
  }

  async function openProjectDetail(projectId) {
    const project = findEntity('projects', projectId);
    openModal({
      eyebrow: 'Project investigation',
      title: project ? project.name : 'Project details',
      description: project ? project.workspace_name : projectId,
      wide: true,
      mode: 'detail',
      body: loadingPanel('Loading project membership and documents…'),
    });
    try {
      const detail = await apiJson(
        `/v1/app-admin/projects/${encodeURIComponent(projectId)}/detail`,
        {},
        'Could not load project details.',
      );
      const record = detail.project;
      const lifecycle = record.deleted_at ? 'Deleted' : record.archived_at ? 'Archived' : 'Active';
      openModal({
        eyebrow: 'Project investigation',
        title: record.name,
        description: record.workspace_name,
        wide: true,
        mode: 'detail',
        body: `
          <div class="admin-detail-header">
            <span class="admin-avatar admin-avatar--project admin-avatar--large">${escapeHtml(initials(record.name))}</span>
            <div>
              <div class="admin-detail-badges">
                ${badge(lifecycle, record.deleted_at ? 'danger' : record.archived_at ? 'warning' : 'online')}
                ${badge(`${formatCount(record.document_count)} live documents`, 'view')}
              </div>
              <code>${escapeHtml(record.id)}</code>
            </div>
            <button class="admin-button admin-button--secondary" type="button" data-admin-action="copy-value" data-value="${escapeAttribute(record.id)}">Copy project ID</button>
          </div>
          ${record.description ? `<section class="admin-inline-note"><strong>Project description</strong><p>${escapeHtml(record.description)}</p></section>` : ''}
          <dl class="admin-detail-grid">
            <div><dt>Workspace</dt><dd>${escapeHtml(record.workspace_name)}</dd></div>
            <div><dt>Direct members</dt><dd>${escapeHtml(formatCount(record.member_count))}</dd></div>
            <div><dt>Live documents</dt><dd>${escapeHtml(formatCount(record.document_count))}</dd></div>
            <div><dt>Trashed documents</dt><dd>${escapeHtml(formatCount(record.trashed_document_count))}</dd></div>
            <div><dt>Created</dt><dd>${escapeHtml(formatDate(record.created_at))}</dd></div>
            <div><dt>Updated</dt><dd>${escapeHtml(formatDate(record.updated_at))}</dd></div>
          </dl>
          <div class="admin-detail-actions">
            <button class="admin-button admin-button--secondary" type="button" data-admin-action="project-workspace" data-id="${escapeAttribute(record.workspace_id)}">Inspect workspace</button>
            <button class="admin-button admin-button--secondary" type="button" data-admin-action="project-documents" data-id="${escapeAttribute(record.id)}">View documents</button>
            <button class="admin-button admin-button--secondary" type="button" data-admin-action="edit-project" data-id="${escapeAttribute(record.id)}">Edit project</button>
            ${record.deleted_at
              ? `<button class="admin-button admin-button--primary" type="button" data-admin-action="restore-project" data-id="${escapeAttribute(record.id)}">Restore project</button>`
              : record.archived_at
                ? `<button class="admin-button admin-button--secondary" type="button" data-admin-action="unarchive-project" data-id="${escapeAttribute(record.id)}">Unarchive project</button>`
                : `<button class="admin-button admin-button--secondary" type="button" data-admin-action="archive-project" data-id="${escapeAttribute(record.id)}">Archive project</button>`}
            ${record.deleted_at ? '' : `<button class="admin-button admin-button--danger" type="button" data-admin-action="delete-project" data-id="${escapeAttribute(record.id)}">Delete project</button>`}
          </div>
          <div class="admin-detail-columns">
            <section class="admin-detail-section">
              <header><strong>Direct project members</strong><span>${escapeHtml(formatCount(detail.members.length))}</span></header>
              <div class="admin-detail-list">
                ${detail.members.length ? detail.members.map((member) => `
                  <button type="button" data-admin-action="project-member-user" data-id="${escapeAttribute(member.user_id)}">
                    <span>
                      <strong>${escapeHtml(member.display_name || member.email)}</strong>
                      <small>${escapeHtml(member.email)} · Added ${escapeHtml(formatDate(member.added_at))}</small>
                    </span>
                    ${badge(member.disabled_at ? `${humanize(member.role)} · disabled` : humanize(member.role), member.disabled_at ? 'danger' : 'view')}
                  </button>
                `).join('') : '<div class="admin-empty-state admin-empty-state--small"><strong>No direct project members</strong><p>Workspace membership may still grant access.</p></div>'}
              </div>
            </section>
            <section class="admin-detail-section">
              <header><strong>Project documents</strong><span>${escapeHtml(formatCount(detail.documents.length))}</span></header>
              <div class="admin-detail-list">
                ${detail.documents.length ? detail.documents.map((document) => `
                  <button type="button" data-admin-action="open-document-by-id" data-id="${escapeAttribute(document.id)}">
                    <span>
                      <strong>${escapeHtml(document.name)}</strong>
                      <small>${escapeHtml(document.owner_display_name)} · ${escapeHtml(humanize(document.kind))} · ${escapeHtml(relativeTime(document.updated_at))}</small>
                    </span>
                    ${badge(document.deleted_at ? 'Trashed' : 'Live', document.deleted_at ? 'danger' : 'online')}
                  </button>
                `).join('') : '<div class="admin-empty-state admin-empty-state--small"><strong>No project documents</strong></div>'}
              </div>
            </section>
          </div>
        `,
      });
    } catch (error) {
      openModal({
        eyebrow: 'Project investigation',
        title: 'Could not load project',
        description: projectId,
        body: `<section class="admin-inline-warning"><strong>Request failed</strong><p>${escapeHtml(error.message)}</p></section>`,
      });
    }
  }

  function openEditProject(projectId) {
    const project = findEntity('projects', projectId);
    if (!project) return;
    openModal({
      eyebrow: 'Project mutation',
      title: 'Edit project',
      description: project.workspace_name,
      submitLabel: 'Save project',
      body: `
        ${modalField('Project name', 'name', project.name, { required: true, maxLength: 120 })}
        ${modalField('Description', 'description', project.description || '', {
          textarea: true,
          maxLength: 2000,
          placeholder: 'Describe the purpose or operating context of this project.',
          help: 'An empty description clears the stored value.',
        })}
        ${modalField('Operator note', 'note', '', {
          textarea: true,
          maxLength: 500,
          placeholder: 'Why is this project changing?',
          help: 'Stored with the owner audit entry.',
        })}
      `,
      onSubmit: async (formData) => {
        await apiJson(`/v1/app-admin/projects/${encodeURIComponent(project.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: String(formData.get('name') || '').trim(),
            description: String(formData.get('description') || '').trim() || null,
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, 'Project update failed.');
        await refreshAfterMutation('projects', `Updated ${project.name}.`);
      },
    });
  }

  function openProjectArchive(projectId, archived) {
    const project = findEntity('projects', projectId);
    if (!project) return;
    const phrase = archived ? 'ARCHIVE' : 'UNARCHIVE';
    openModal({
      eyebrow: 'Project organization',
      title: archived ? 'Archive project' : 'Unarchive project',
      description: `${project.name} · ${project.workspace_name}`,
      submitLabel: archived ? 'Archive project' : 'Unarchive project',
      body: confirmationBody(
        archived
          ? 'The project moves out of the active workspace project list. Documents remain live and accessible.'
          : 'The project returns to the active project list with its existing members and documents.',
        phrase,
        { heading: archived ? 'Move project to archive' : 'Return project to active work' },
      ),
      onSubmit: async (formData) => {
        if (String(formData.get('confirmation') || '').trim() !== phrase) {
          throw new Error(`Type ${phrase} exactly.`);
        }
        await apiJson(`/v1/app-admin/projects/${encodeURIComponent(project.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            archived,
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, archived ? 'Project archive failed.' : 'Project unarchive failed.');
        await refreshAfterMutation(
          'projects',
          archived ? `Archived ${project.name}.` : `Unarchived ${project.name}.`,
        );
      },
    });
  }

  function openProjectLifecycle(projectId, restoring) {
    const project = findEntity('projects', projectId);
    if (!project) return;
    const phrase = restoring ? 'RESTORE' : project.name;
    openModal({
      eyebrow: 'Project lifecycle',
      title: restoring ? 'Restore project' : 'Delete project',
      description: `${project.name} · ${project.workspace_name}`,
      submitLabel: restoring ? 'Restore project' : 'Delete project',
      tone: restoring ? '' : 'danger',
      body: confirmationBody(
        restoring
          ? 'The project becomes visible again. Its prior archive state and attached documents remain unchanged.'
          : 'This soft-deletes the project record. Documents stay in the workspace and can still be inspected independently.',
        phrase,
        {
          danger: !restoring,
          heading: restoring ? 'Restore this project' : 'Soft-delete this project',
        },
      ),
      onSubmit: async (formData) => {
        if (String(formData.get('confirmation') || '').trim() !== phrase) {
          throw new Error(`Type ${phrase} exactly.`);
        }
        await apiJson(`/v1/app-admin/projects/${encodeURIComponent(project.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            deleted: !restoring,
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, restoring ? 'Project restore failed.' : 'Project deletion failed.');
        await refreshAfterMutation(
          'projects',
          restoring ? `Restored ${project.name}.` : `Deleted ${project.name}.`,
          { relatedViews: ['documents'] },
        );
      },
    });
  }

  function openDocumentDetail(documentId) {
    const document = findEntity('documents', documentId);
    if (!document) return;
    const updateSequence = Math.max(0, Number(document.latest_update_seq) || 0);
    const snapshotSequence = Math.max(0, Number(document.latest_snapshot_seq) || 0);
    const snapshotLag = Math.max(0, updateSequence - snapshotSequence);
    const attachedReferenceCount = [document.manifest_url, document.thumbnail_url].filter(Boolean).length;
    openModal({
      eyebrow: 'Document investigation',
      title: document.name,
      description: `${document.workspace_name} workspace · ${humanize(document.kind)} content record`,
      wide: true,
      mode: 'detail',
      variant: 'document-detail',
      body: `
        <section class="admin-document-investigation-hero">
          <div class="admin-document-investigation-preview${document.deleted_at ? ' is-deleted' : ''}">
            ${documentThumbnail(document, true)}
            <span>${escapeHtml(humanize(document.kind))}</span>
            <i aria-label="${escapeAttribute(document.deleted_at ? 'Trashed document' : 'Live document')}"></i>
          </div>
          <div class="admin-document-investigation-identity">
            <div class="admin-detail-badges">
              ${badge(document.deleted_at ? 'Trashed' : 'Live', document.deleted_at ? 'danger' : 'online')}
              ${badge(humanize(document.kind), document.kind === 'board' ? 'warning' : 'view')}
              ${document.manifest_url ? badge('Manifest attached', 'online') : badge('No manifest', 'view')}
            </div>
            <p>Owned by <strong>${escapeHtml(document.owner_display_name || 'Unknown owner')}</strong> in <strong>${escapeHtml(document.workspace_name)}</strong>.</p>
            <div class="admin-document-id-row">
              <code>${escapeHtml(document.id)}</code>
              <button type="button" data-admin-action="copy-value" data-value="${escapeAttribute(document.id)}" aria-label="Copy document ID" title="Copy document ID">${icon('copy')}</button>
            </div>
          </div>
          <div class="admin-document-investigation-updated">
            <span>Last updated</span>
            <strong>${escapeHtml(relativeTime(document.updated_at))}</strong>
            <small>${escapeHtml(formatDate(document.updated_at))}</small>
          </div>
        </section>
        <section class="admin-document-command-bar">
          <div>
            <span>Document controls</span>
            <strong>Product-wide changes are recorded in the owner audit log</strong>
          </div>
          <div class="admin-document-command-actions">
            ${document.deleted_at ? '' : `<a class="admin-button admin-button--primary" href="${escapeAttribute(documentUrl(document))}" target="_blank" rel="noopener">${icon('external-link')}<span>Open in app</span></a>`}
            <button class="admin-button admin-button--secondary" type="button" data-admin-action="edit-document" data-id="${escapeAttribute(document.id)}">${icon('edit')}<span>Edit</span></button>
            ${document.deleted_at
              ? `<button class="admin-button admin-button--primary" type="button" data-admin-action="restore-document" data-id="${escapeAttribute(document.id)}">${icon('check')}<span>Restore</span></button>`
              : `<button class="admin-button admin-button--danger" type="button" data-admin-action="trash-document" data-id="${escapeAttribute(document.id)}">${icon('trash')}<span>Trash</span></button>`}
          </div>
        </section>
        <div class="admin-document-investigation-grid">
          <main>
            <section class="admin-document-context-section">
              <header><div><strong>Document context</strong><small>Navigate through the content ownership chain</small></div><span>3 relationships</span></header>
              <div class="admin-document-context-grid">
                <button class="admin-document-context-card" type="button" data-admin-action="document-workspace" data-id="${escapeAttribute(document.workspace_id)}" aria-label="Inspect workspace ${escapeAttribute(document.workspace_name)}">
                  <span>${icon('building')}</span>
                  <div><small>Workspace</small><strong>${escapeHtml(document.workspace_name)}</strong><code>${escapeHtml(document.workspace_id)}</code></div>
                  <i aria-hidden="true">${icon('arrow-right')}</i>
                </button>
                ${document.project_id ? `
                  <button class="admin-document-context-card" type="button" data-admin-action="document-project" data-id="${escapeAttribute(document.project_id)}" aria-label="Inspect project ${escapeAttribute(document.project_name || document.project_id)}">
                    <span>${icon('folder')}</span>
                    <div><small>Project</small><strong>${escapeHtml(document.project_name || 'Unnamed project')}</strong><code>${escapeHtml(document.project_id)}</code></div>
                    <i aria-hidden="true">${icon('arrow-right')}</i>
                  </button>
                ` : `
                  <article class="admin-document-context-card is-empty">
                    <span>${icon('folder')}</span>
                    <div><small>Project</small><strong>No project assigned</strong><code>Workspace root</code></div>
                  </article>
                `}
                <button class="admin-document-context-card" type="button" data-admin-action="document-owner" data-id="${escapeAttribute(document.owner_user_id)}" aria-label="Inspect owner ${escapeAttribute(document.owner_display_name || document.owner_email)}">
                  <span>${icon('user')}</span>
                  <div><small>Owner</small><strong>${escapeHtml(document.owner_display_name || 'Unknown owner')}</strong><code>${escapeHtml(document.owner_email || document.owner_user_id)}</code></div>
                  <i aria-hidden="true">${icon('arrow-right')}</i>
                </button>
              </div>
            </section>
            <section class="admin-document-storage-section">
              <header><div><strong>Storage assets</strong><small>Source references attached to this content record</small></div><span>${escapeHtml(attachedReferenceCount)}/2 attached</span></header>
              <div>
                ${documentStorageReference('Manifest URL', document.manifest_url, 'document')}
                ${documentStorageReference('Thumbnail URL', document.thumbnail_url, 'eye')}
              </div>
            </section>
          </main>
          <aside>
            <section class="admin-document-sync-card">
              <header><div><span>Revision activity</span><strong>Sync state</strong></div><i aria-hidden="true"></i></header>
              <dl>
                <div><dt>Update sequence</dt><dd>${escapeHtml(formatCount(updateSequence))}</dd></div>
                <div><dt>Snapshot sequence</dt><dd>${escapeHtml(formatCount(snapshotSequence))}</dd></div>
                <div><dt>Snapshot lag</dt><dd>${escapeHtml(formatCount(snapshotLag))}</dd></div>
              </dl>
              <p>${escapeHtml(snapshotLag ? `${formatCount(snapshotLag)} update events are newer than the latest snapshot.` : 'The latest snapshot is aligned with the update stream.')}</p>
            </section>
            <section class="admin-document-timeline-section">
              <header><div><strong>Timeline</strong><small>Record creation and latest activity</small></div></header>
              <dl>
                <div><span>${icon('plus')}</span><dt>Created</dt><dd><strong>${escapeHtml(relativeTime(document.created_at))}</strong><small>${escapeHtml(formatDate(document.created_at))}</small></dd></div>
                <div><span>${icon('sparkles')}</span><dt>Updated</dt><dd><strong>${escapeHtml(relativeTime(document.updated_at))}</strong><small>${escapeHtml(formatDate(document.updated_at))}</small></dd></div>
              </dl>
            </section>
          </aside>
        </div>
      `,
    });
  }

  function openEditDocument(documentId) {
    const document = findEntity('documents', documentId);
    if (!document) return;
    openModal({
      eyebrow: 'Content mutation',
      title: 'Edit document',
      description: `Update the product-wide identity for ${document.name}`,
      submitLabel: 'Save document',
      variant: 'document-form',
      footerNote: 'The change is recorded in the owner audit log.',
      body: `
        ${documentNestedContext(document, 'Editing content identity')}
        <section class="admin-document-form-panel">
          <header><div><strong>Document identity</strong><small>Names update across admin directories and normal product surfaces</small></div><span>Required</span></header>
          <div>
            ${modalField('Document name', 'name', document.name, { required: true, autofocus: true, maxLength: 200 })}
            ${modalField('Operator note', 'note', '', {
              textarea: true,
              maxLength: 500,
              placeholder: 'Why is this document changing?',
              help: 'Optional context stored with the owner audit entry.',
            })}
          </div>
        </section>
      `,
      onSubmit: async (formData) => {
        await apiJson(`/v1/app-admin/documents/${encodeURIComponent(document.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: String(formData.get('name') || '').trim(),
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, 'Document update failed.');
        await refreshAfterMutation('documents', `Updated ${document.name}.`);
      },
    });
  }

  function openDocumentLifecycle(documentId, restoring) {
    const document = findEntity('documents', documentId);
    if (!document) return;
    const phrase = restoring ? 'RESTORE' : document.name;
    openModal({
      eyebrow: 'Content lifecycle',
      title: restoring ? 'Restore document' : 'Trash document',
      description: `${document.name} · ${document.workspace_name}`,
      submitLabel: restoring ? 'Restore document' : 'Trash document',
      tone: restoring ? '' : 'danger',
      variant: 'document-lifecycle',
      footerNote: restoring ? 'Storage references and revision history remain attached.' : 'This is a reversible soft delete.',
      body: `
        ${documentNestedContext(document, restoring ? 'Restoring content access' : 'Changing content lifecycle')}
        ${confirmationBody(
          restoring
            ? 'The document returns to the live content directory. Existing storage references and history stay attached.'
            : 'The document is soft-deleted and may stop opening in the normal application until restored.',
          phrase,
          {
            danger: !restoring,
            heading: restoring ? 'Return content to the workspace' : 'Move content to trash',
          },
        )}
      `,
      onSubmit: async (formData) => {
        if (String(formData.get('confirmation') || '').trim() !== phrase) {
          throw new Error(`Type ${phrase} exactly.`);
        }
        await apiJson(`/v1/app-admin/documents/${encodeURIComponent(document.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            deleted: !restoring,
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, restoring ? 'Document restore failed.' : 'Document trash failed.');
        await refreshAfterMutation('documents', restoring ? `Restored ${document.name}.` : `Trashed ${document.name}.`);
      },
    });
  }

  function openJobDetail(jobId) {
    const job = findEntity('jobs', jobId);
    if (!job) return;
    const status = String(job.status || '').toLowerCase();
    const isActive = status === 'in_progress';
    const isFailed = status === 'failed';
    const isCompleted = status === 'completed';
    const attemptCount = Number(job.attempts || 0);
    const result = job.result && typeof job.result === 'object' ? job.result : null;
    const resultKeyCount = result ? Object.keys(result).length : 0;
    const resultPayload = prettyJson(job.result);
    const outputFormat = result && result.format ? humanize(result.format) : 'Structured JSON';
    const outputBytes = result && result.bytes != null ? formatByteSize(result.bytes) : '—';
    const outputLocation = result && (result.object_key || result.path || result.url || result.bucket);
    const contentType = result && (result.content_type || result.mime_type || result.type);
    const retryable = result && Object.prototype.hasOwnProperty.call(result, 'retryable')
      ? Boolean(result.retryable)
      : null;
    const statusTitle = isCompleted ? 'Delivery complete' : isFailed ? 'Execution failed' : isActive ? 'Processing' : humanize(status);
    const statusSummary = isCompleted
      ? 'The pipeline finished and retained a terminal output payload for investigation.'
      : isFailed
        ? 'The pipeline reached a terminal failure. Error and result context remain attached to this durable record.'
        : isActive
          ? 'The worker is still processing this record. Deletion remains locked until execution reaches a terminal state.'
          : 'This durable pipeline record is available for operator investigation.';
    openModal({
      eyebrow: 'Pipeline investigation',
      title: `${humanize(job.kind)} job`,
      description: `${job.workspace_name} · ${humanize(job.status)} execution · ${formatCount(attemptCount)} ${attemptCount === 1 ? 'attempt' : 'attempts'}`,
      wide: true,
      mode: 'detail',
      variant: 'job-detail',
      body: `
        <section class="admin-job-hero is-${escapeAttribute(status)}">
          <span class="admin-job-hero-mark" aria-hidden="true">
            ${escapeHtml(initials(job.kind))}
            <i>${icon('chart')}</i>
          </span>
          <div class="admin-job-hero-identity">
            <div class="admin-detail-badges">
              ${badge(humanize(job.status), statusTone(job.status))}
              ${badge(humanize(job.kind), 'view')}
              ${badge(`${formatCount(attemptCount)} attempt${attemptCount === 1 ? '' : 's'}`, attemptCount > 1 ? 'warning' : 'view')}
            </div>
            <p><strong>${escapeHtml(statusTitle)}</strong> · ${escapeHtml(statusSummary)}</p>
            <div class="admin-job-id-row">
              <code>${escapeHtml(job.id)}</code>
              <button type="button" data-admin-action="copy-value" data-value="${escapeAttribute(job.id)}" aria-label="Copy job ID" title="Copy job ID">${icon('copy')}</button>
            </div>
          </div>
          <div class="admin-job-hero-time">
            <span>${isActive ? 'Execution started' : 'Started'}</span>
            <strong>${escapeHtml(relativeTime(job.started_at))}</strong>
            <small>${escapeHtml(formatDate(job.started_at))}</small>
          </div>
        </section>
        <section class="admin-job-command-bar">
          <div>
            <span>Pipeline controls</span>
            <strong>${isActive ? 'This active record is protected from deletion' : 'Terminal record deletion is permanent and audited'}</strong>
          </div>
          <div class="admin-job-command-actions">
            <button class="admin-button admin-button--secondary" type="button" data-admin-action="job-workspace" data-id="${escapeAttribute(job.workspace_id)}">${icon('building')}<span>Workspace</span></button>
            ${job.document_id ? `<button class="admin-button admin-button--secondary" type="button" data-admin-action="job-document" data-id="${escapeAttribute(job.document_id)}">${icon('document')}<span>Document</span></button>` : ''}
            ${isActive
              ? `<span class="admin-job-command-lock">${icon('shield')}<span>Deletion locked</span></span>`
              : `<button class="admin-button admin-button--danger" type="button" data-admin-action="delete-job" data-id="${escapeAttribute(job.id)}">${icon('trash')}<span>Delete record</span></button>`}
          </div>
        </section>
        <div class="admin-job-investigation-grid">
          <main>
            <section class="admin-job-overview-section">
              <header><div><strong>Execution overview</strong><small>State, attempts, duration, and terminal context</small></div><span class="is-${escapeAttribute(status)}">${escapeHtml(isActive ? 'Live' : 'Terminal')}</span></header>
              <dl class="admin-job-stat-grid">
                <div><span>${icon(isFailed ? 'warning' : isCompleted ? 'check' : 'chart')}</span><dt>Status</dt><dd>${escapeHtml(humanize(job.status))}<small>${escapeHtml(isActive ? 'Worker active' : 'Execution closed')}</small></dd></div>
                <div><span>${icon('target')}</span><dt>Attempts</dt><dd>${escapeHtml(formatCount(attemptCount))}<small>${attemptCount > 1 ? 'Retried execution' : 'Single execution'}</small></dd></div>
                <div><span>${icon('sessions')}</span><dt>Duration</dt><dd>${escapeHtml(formatDuration(job.started_at, job.finished_at))}<small>${escapeHtml(isActive ? 'Still accumulating' : 'Wall-clock runtime')}</small></dd></div>
                <div><span>${icon('command')}</span><dt>Payload keys</dt><dd>${escapeHtml(formatCount(resultKeyCount))}<small>${resultKeyCount ? 'Terminal fields' : 'No payload yet'}</small></dd></div>
              </dl>
            </section>
            <section class="admin-job-flow-section">
              <header><div><strong>Execution path</strong><small>Durable record progression through the pipeline</small></div><span>${escapeHtml(humanize(job.kind))}</span></header>
              <ol class="admin-job-flow-track is-${escapeAttribute(status)}">
                <li class="is-complete"><i>${icon('plus')}</i><div><span>Record accepted</span><strong>${escapeHtml(humanize(job.kind))} pipeline</strong></div></li>
                <li class="is-complete"><i>${icon('chart')}</i><div><span>Execution started</span><strong>${escapeHtml(formatDate(job.started_at))}</strong></div></li>
                <li class="${isActive ? 'is-active' : isFailed ? 'is-failed' : 'is-complete'}"><i>${icon(isActive ? 'sessions' : isFailed ? 'warning' : 'check')}</i><div><span>${isActive ? 'Worker activity' : 'Execution finished'}</span><strong>${escapeHtml(isActive ? 'Processing now' : formatDate(job.finished_at))}</strong></div></li>
              </ol>
            </section>
            <section class="admin-job-context-section">
              <header><div><strong>Execution context</strong><small>Product records connected to this pipeline run</small></div></header>
              <div class="admin-job-context-grid">
                <button type="button" data-admin-action="job-workspace" data-id="${escapeAttribute(job.workspace_id)}">
                  <span>${icon('building')}</span><div><small>Workspace</small><strong>${escapeHtml(job.workspace_name)}</strong><code>${escapeHtml(job.workspace_id)}</code></div><i>${icon('arrow-right')}</i>
                </button>
                ${job.document_id ? `
                  <button type="button" data-admin-action="job-document" data-id="${escapeAttribute(job.document_id)}">
                    <span>${icon('document')}</span><div><small>Document</small><strong>${escapeHtml(job.document_name || 'Removed document')}</strong><code>${escapeHtml(job.document_id)}</code></div><i>${icon('arrow-right')}</i>
                  </button>
                ` : `
                  <article>
                    <span>${icon('document')}</span><div><small>Document</small><strong>No document attached</strong><p>This ${escapeHtml(humanize(job.kind).toLowerCase())} job runs at workspace or pipeline scope.</p></div><em>Optional</em>
                  </article>
                `}
              </div>
            </section>
            ${job.error ? `
              <section class="admin-job-error-section">
                <header><div><span>${icon('warning')}</span><div><strong>Terminal error</strong><small>Worker-provided failure detail retained with this execution</small></div></div><button type="button" data-admin-action="copy-value" data-value="${escapeAttribute(job.error)}" aria-label="Copy terminal error">${icon('copy')}<span>Copy error</span></button></header>
                <pre>${escapeHtml(job.error)}</pre>
                <footer><span>${retryable == null ? 'Retry policy was not reported' : retryable ? 'Payload reports this failure as retryable' : 'Payload reports this failure as non-retryable'}</span><code>${escapeHtml(formatCount(String(job.error).length))} characters</code></footer>
              </section>
            ` : `
              <section class="admin-job-outcome-section is-${escapeAttribute(status)}">
                <span>${icon(isActive ? 'sessions' : 'check')}</span>
                <div><strong>${escapeHtml(isActive ? 'Awaiting terminal output' : 'Terminal output retained')}</strong><p>${escapeHtml(isActive ? 'Result fields will appear after the worker completes this execution.' : `${formatCount(resultKeyCount)} result fields are available for inspection and export tracing.`)}</p></div>
                <em>${escapeHtml(isActive ? 'In progress' : outputFormat)}</em>
              </section>
            `}
            <section class="admin-job-payload-section">
              <header><div><strong>Result payload</strong><small>${resultKeyCount ? 'Exact terminal data returned by the pipeline worker' : 'No terminal payload has been reported'}</small></div>${resultKeyCount ? `<button type="button" data-admin-action="copy-value" data-value="${escapeAttribute(resultPayload)}" aria-label="Copy result payload">${icon('copy')}<span>Copy JSON</span></button>` : '<span>Empty</span>'}</header>
              ${resultKeyCount ? `<pre>${escapeHtml(resultPayload)}</pre>` : `<div class="admin-job-payload-empty"><span>${icon('command')}</span><div><strong>No result payload</strong><small>${escapeHtml(isActive ? 'The active worker has not produced terminal data yet.' : 'This terminal record contains no structured result fields.')}</small></div></div>`}
            </section>
          </main>
          <aside>
            <section class="admin-job-health-card is-${escapeAttribute(status)}">
              <header><div><span>Pipeline state</span><strong>${escapeHtml(statusTitle)}</strong></div><i aria-hidden="true"></i></header>
              <div class="admin-job-health-signal"><span></span><span></span><span></span><span></span><span></span></div>
              <dl>
                <div><dt>Attempts</dt><dd>${escapeHtml(formatCount(attemptCount))}</dd></div>
                <div><dt>Duration</dt><dd>${escapeHtml(formatDuration(job.started_at, job.finished_at))}</dd></div>
                <div><dt>Payload</dt><dd>${escapeHtml(resultKeyCount ? `${formatCount(resultKeyCount)} keys` : 'Empty')}</dd></div>
              </dl>
              <p>${escapeHtml(statusSummary)}</p>
            </section>
            <section class="admin-job-output-card">
              <header><span>${icon(isFailed ? 'warning' : 'sparkles')}</span><div><small>${isFailed ? 'Failure diagnostics' : 'Output summary'}</small><strong>${escapeHtml(isFailed ? (retryable === true ? 'Retryable failure' : retryable === false ? 'Non-retryable failure' : 'Pipeline error') : isActive ? 'Output pending' : outputFormat)}</strong></div></header>
              <dl>
                ${isFailed ? `
                  <div><dt>Error detail</dt><dd>${escapeHtml(job.error ? 'Attached' : 'Missing')}</dd></div>
                  <div><dt>Retryable</dt><dd>${escapeHtml(retryable == null ? 'Not reported' : retryable ? 'Yes' : 'No')}</dd></div>
                  <div><dt>Result context</dt><dd>${escapeHtml(`${formatCount(resultKeyCount)} fields`)}</dd></div>
                ` : `
                  <div><dt>Format</dt><dd>${escapeHtml(isActive ? 'Pending' : outputFormat)}</dd></div>
                  <div><dt>Size</dt><dd>${escapeHtml(isActive ? 'Pending' : outputBytes)}</dd></div>
                  <div><dt>Content type</dt><dd title="${escapeAttribute(contentType || 'Not reported')}">${escapeHtml(isActive ? 'Pending' : contentType || 'Not reported')}</dd></div>
                `}
              </dl>
              ${outputLocation && !isFailed ? `<div class="admin-job-output-location"><span>Output location</span><code title="${escapeAttribute(outputLocation)}">${escapeHtml(outputLocation)}</code></div>` : ''}
            </section>
            <section class="admin-job-timeline-section">
              <header><div><strong>Execution timeline</strong><small>Worker activity and terminal state</small></div></header>
              <dl>
                <div><span>${icon('chart')}</span><dt>Started</dt><dd><strong>${escapeHtml(relativeTime(job.started_at))}</strong><small>${escapeHtml(formatDate(job.started_at))}</small></dd></div>
                ${job.finished_at ? `<div class="${isFailed ? 'is-danger' : ''}"><span>${icon(isFailed ? 'warning' : 'check')}</span><dt>Finished</dt><dd><strong>${escapeHtml(relativeTime(job.finished_at))}</strong><small>${escapeHtml(formatDate(job.finished_at))}</small></dd></div>` : `<div class="is-active"><span>${icon('sessions')}</span><dt>Current</dt><dd><strong>Worker active</strong><small>${escapeHtml(formatDuration(job.started_at, null))} elapsed</small></dd></div>`}
              </dl>
            </section>
          </aside>
        </div>
      `,
    });
  }

  function openDeleteJob(jobId) {
    const job = findEntity('jobs', jobId);
    if (!job || job.status === 'in_progress') return;
    openModal({
      eyebrow: 'Pipeline record lifecycle',
      title: 'Delete job record',
      description: `${humanize(job.kind)} · ${job.id}`,
      submitLabel: 'Delete record',
      tone: 'danger',
      variant: 'job-lifecycle',
      footerNote: 'This removes the durable pipeline record only; product content and exported objects are unchanged.',
      body: `
        ${jobNestedContext(job, 'Permanently deleting pipeline history')}
        <section class="admin-job-lifecycle-impact">
          <header><div><strong>Review deletion impact</strong><small>This operation is intentionally narrower than deleting workspace content</small></div><span>Permanent</span></header>
          <div class="admin-job-impact-grid">
            <article><span>${icon('trash')}</span><div><strong>Record removed</strong><small>The durable execution row and its timestamps are permanently deleted.</small></div></article>
            <article><span>${icon('command')}</span><div><strong>Diagnostics removed</strong><small>${job.error ? 'The terminal error and result payload' : 'The retained result payload'} will no longer be available here.</small></div></article>
            <article><span>${icon('shield')}</span><div><strong>Content preserved</strong><small>Workspace, document, and exported objects are not deleted by this action.</small></div></article>
          </div>
        </section>
        <section class="admin-job-confirmation-panel">
          ${confirmationBody(
            'The durable job execution row, including its error or result payload, will be permanently deleted. This cannot be restored.',
            'DELETE',
            { danger: true, note: false, heading: 'Permanently delete this record' },
          )}
        </section>
      `,
      onSubmit: async (formData) => {
        if (String(formData.get('confirmation') || '').trim() !== 'DELETE') {
          throw new Error('Type DELETE exactly.');
        }
        const result = await apiJson(`/v1/app-admin/jobs/${encodeURIComponent(job.id)}`, {
          method: 'DELETE',
        }, 'Job deletion failed.');
        await refreshAfterMutation('jobs', result.message || `Deleted job ${job.id}.`);
      },
    });
  }

  function openAccessDetail(accessId) {
    const item = findEntity('access', accessId);
    if (!item) return;
    const isInvite = item.kind === 'workspace_invite';
    const pending = item.status === 'pending';
    openModal({
      eyebrow: 'Access investigation',
      title: isInvite ? 'Workspace invitation' : 'Seat request',
      description: `${item.email} · ${item.workspace_name}`,
      wide: true,
      mode: 'detail',
      body: `
        <div class="admin-detail-header">
          <span class="admin-job-mark admin-job-mark--large">${escapeHtml(isInvite ? 'IN' : 'SR')}</span>
          <div>
            <div class="admin-detail-badges">
              ${badge(humanize(item.status), statusTone(item.status))}
              ${badge(humanize(item.role), 'view')}
              ${item.current_role ? badge(`Current ${humanize(item.current_role)}`, 'view') : ''}
            </div>
            <code>${escapeHtml(item.id)}</code>
          </div>
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="copy-value" data-value="${escapeAttribute(item.id)}">Copy access ID</button>
        </div>
        <dl class="admin-detail-grid">
          <div><dt>Recipient</dt><dd>${escapeHtml(item.display_name || item.email)}</dd></div>
          <div><dt>Email</dt><dd>${escapeHtml(item.email)}</dd></div>
          <div><dt>Workspace</dt><dd>${escapeHtml(item.workspace_name)}</dd></div>
          <div><dt>Requested role</dt><dd>${escapeHtml(humanize(item.role))}</dd></div>
          <div><dt>Created</dt><dd>${escapeHtml(formatDate(item.created_at))}</dd></div>
          <div><dt>Expires</dt><dd>${escapeHtml(formatDate(item.expires_at))}</dd></div>
          ${item.source ? `<div><dt>Request source</dt><dd>${escapeHtml(humanize(item.source))}</dd></div>` : ''}
          ${item.token_prefix ? `<div><dt>Token prefix</dt><dd><code>${escapeHtml(item.token_prefix)}</code></dd></div>` : ''}
          ${item.invited_by_label ? `<div><dt>Invited by</dt><dd>${escapeHtml(item.invited_by_label)}</dd></div>` : ''}
          ${item.decided_by_label ? `<div><dt>Decided by</dt><dd>${escapeHtml(item.decided_by_label)}</dd></div>` : ''}
          ${item.decided_at ? `<div><dt>Decided</dt><dd>${escapeHtml(formatDate(item.decided_at))}</dd></div>` : ''}
        </dl>
        ${item.note ? `<section class="admin-inline-note"><strong>Requester note</strong><p>${escapeHtml(item.note)}</p></section>` : ''}
        <div class="admin-detail-actions">
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="access-workspace" data-id="${escapeAttribute(item.workspace_id)}">Inspect workspace</button>
          ${item.user_id ? `<button class="admin-button admin-button--secondary" type="button" data-admin-action="access-user" data-id="${escapeAttribute(item.user_id)}">Inspect user</button>` : ''}
          ${pending && isInvite ? `<button class="admin-button admin-button--danger" type="button" data-admin-action="cancel-access-invite" data-id="${escapeAttribute(item.id)}">Cancel invite</button>` : ''}
          ${pending && !isInvite ? `
            <button class="admin-button admin-button--primary" type="button" data-admin-action="approve-seat-request" data-id="${escapeAttribute(item.id)}">Approve request</button>
            <button class="admin-button admin-button--danger" type="button" data-admin-action="deny-seat-request" data-id="${escapeAttribute(item.id)}">Deny request</button>
          ` : ''}
        </div>
      `,
    });
  }

  function openCancelAccessInvite(accessId) {
    const item = findEntity('access', accessId);
    if (!item || item.kind !== 'workspace_invite' || item.status !== 'pending') return;
    openModal({
      eyebrow: 'Invitation lifecycle',
      title: 'Cancel workspace invitation',
      description: `${item.email} · ${item.workspace_name}`,
      submitLabel: 'Cancel invitation',
      tone: 'danger',
      body: confirmationBody(
        'The invitation token becomes unusable immediately. The recipient is not removed from the workspace if they already joined through another path.',
        item.email,
        { danger: true, heading: 'Invalidate this invitation' },
      ),
      onSubmit: async (formData) => {
        const confirmation = String(formData.get('confirmation') || '').trim();
        if (confirmation !== item.email) {
          throw new Error(`Type ${item.email} exactly.`);
        }
        const result = await apiJson(
          `/v1/app-admin/access/invites/${encodeURIComponent(item.id)}/cancel`,
          {
            method: 'POST',
            body: JSON.stringify({
              confirmation,
              note: String(formData.get('note') || '').trim() || null,
            }),
          },
          'Invitation cancellation failed.',
        );
        await refreshAfterMutation('access', result.message || `Cancelled the invite for ${item.email}.`);
      },
    });
  }

  function openSeatDecision(accessId, approving) {
    const item = findEntity('access', accessId);
    if (!item || item.kind !== 'seat_request' || item.status !== 'pending') return;
    openModal({
      eyebrow: 'Seat decision',
      title: approving ? 'Approve seat request' : 'Deny seat request',
      description: `${item.display_name || item.email} · ${item.workspace_name}`,
      submitLabel: approving ? 'Approve request' : 'Deny request',
      tone: approving ? '' : 'danger',
      body: confirmationBody(
        approving
          ? `The user's workspace role becomes ${humanize(item.role)}. Existing owner roles are never downgraded.`
          : 'The request is closed without changing the current workspace role.',
        item.email,
        {
          danger: !approving,
          heading: approving ? 'Grant requested workspace access' : 'Decline this access request',
        },
      ),
      onSubmit: async (formData) => {
        const confirmation = String(formData.get('confirmation') || '').trim();
        if (confirmation !== item.email) {
          throw new Error(`Type ${item.email} exactly.`);
        }
        const result = await apiJson(
          `/v1/app-admin/access/seat-requests/${encodeURIComponent(item.id)}/decide`,
          {
            method: 'POST',
            body: JSON.stringify({
              action: approving ? 'approve' : 'deny',
              confirmation,
              note: String(formData.get('note') || '').trim() || null,
            }),
          },
          approving ? 'Seat approval failed.' : 'Seat denial failed.',
        );
        await refreshAfterMutation(
          'access',
          result.message || `${approving ? 'Approved' : 'Denied'} the seat request for ${item.email}.`,
          { relatedViews: ['users', 'workspaces'] },
        );
      },
    });
  }

  function openAuditDetail(entryId) {
    const entry = findEntity('audit', entryId);
    if (!entry) return;
    openModal({
      eyebrow: 'Audit evidence',
      title: humanize(entry.action),
      description: `${entry.actor_label} · ${formatDate(entry.created_at)}`,
      wide: true,
      mode: 'detail',
      body: `
        <dl class="admin-detail-grid">
          <div><dt>Action</dt><dd><code>${escapeHtml(entry.action)}</code></dd></div>
          <div><dt>Target type</dt><dd>${escapeHtml(entry.target_type)}</dd></div>
          <div><dt>Target label</dt><dd>${escapeHtml(entry.target_label || 'None')}</dd></div>
          <div><dt>Target ID</dt><dd><code>${escapeHtml(entry.target_id || 'None')}</code></dd></div>
          <div><dt>Actor</dt><dd>${escapeHtml(entry.actor_label)}</dd></div>
          <div><dt>Recorded</dt><dd>${escapeHtml(formatDate(entry.created_at))}</dd></div>
        </dl>
        ${entry.note ? `<section class="admin-inline-note"><strong>Operator note</strong><p>${escapeHtml(entry.note)}</p></section>` : ''}
        <div class="admin-detail-actions">
          ${entry.target_id ? `<button class="admin-button admin-button--secondary" type="button" data-admin-action="open-audit-target" data-target-type="${escapeAttribute(entry.target_type)}" data-target-id="${escapeAttribute(entry.target_id)}">Open target</button>` : ''}
          <button class="admin-button admin-button--secondary" type="button" data-admin-action="copy-value" data-value="${escapeAttribute(entry.id)}">Copy audit ID</button>
        </div>
        <section class="admin-code-section">
          <header><strong>Metadata</strong></header>
          <pre>${escapeHtml(prettyJson(entry.metadata))}</pre>
        </section>
      `,
    });
  }

  const SECURITY_OPERATIONS = Object.freeze({
    'clear-rate-limits': {
      title: 'Clear authentication rate limits',
      description: 'Remove current throttle and resend-cooldown keys.',
      phrase: 'CLEAR RATE LIMITS',
      route: '/v1/app-admin/security/clear-rate-limits',
      danger: false,
      summary: 'Authentication attempts that are currently throttled can retry immediately. Credentials and sessions are unchanged.',
    },
    'revoke-user-sessions': {
      title: 'Revoke every user session',
      description: 'Sign out all application users across the product.',
      phrase: 'REVOKE USER SESSIONS',
      route: '/v1/app-admin/security/revoke-user-sessions',
      danger: true,
      summary: 'Every application user session is deleted from Redis and the persisted sessions table. Users must authenticate again.',
    },
    'revoke-admin-sessions': {
      title: 'Revoke other admin sessions',
      description: 'Invalidate every product-admin session except this one.',
      phrase: 'REVOKE ADMIN SESSIONS',
      route: '/v1/app-admin/security/revoke-other-admin-sessions',
      danger: true,
      summary: 'Other product-owner browser sessions are invalidated. The session authorizing this operation is deliberately preserved.',
    },
    'test-telegram': {
      title: 'Send Telegram delivery test',
      description: 'Verify the configured owner bot and private chat.',
      phrase: 'SEND TELEGRAM TEST',
      route: '/v1/app-admin/security/test-telegram',
      danger: false,
      summary: 'A timestamped test message is sent immediately through the configured Telegram Bot API.',
    },
  });

  function openSecurityOperation(operationId) {
    const operation = SECURITY_OPERATIONS[operationId];
    if (!operation) return;
    openModal({
      eyebrow: 'Global security operation',
      title: operation.title,
      description: operation.description,
      submitLabel: operationId === 'test-telegram' ? 'Send test' : 'Run operation',
      tone: operation.danger ? 'danger' : '',
      body: confirmationBody(operation.summary, operation.phrase, {
        danger: operation.danger,
        heading: 'Exact confirmation required',
      }),
      onSubmit: async (formData) => {
        const confirmation = String(formData.get('confirmation') || '').trim();
        if (confirmation !== operation.phrase) {
          throw new Error(`Type ${operation.phrase} exactly.`);
        }
        const result = await apiJson(operation.route, {
          method: 'POST',
          body: JSON.stringify({
            confirmation,
            note: String(formData.get('note') || '').trim() || null,
          }),
        }, `${operation.title} failed.`);
        invalidate('security', 'overview', 'audit');
        showToast(result.message || `${operation.title} completed.`, 'success');
        await loadSecurity(true);
      },
    });
  }

  function openLogoutConfirmation() {
    openModal({
      eyebrow: 'Owner session',
      title: 'Log out of product admin',
      description: 'This browser session will be invalidated.',
      submitLabel: 'Logout',
      body: confirmationBody(
        'The current product-admin session is removed. Application user sessions are not affected.',
        'LOGOUT',
        { note: false, heading: 'End this owner session' },
      ),
      onSubmit: async (formData) => {
        if (String(formData.get('confirmation') || '').trim() !== 'LOGOUT') {
          throw new Error('Type LOGOUT exactly.');
        }
        try {
          await apiFetch('/v1/app-admin/logout', { method: 'POST' });
        } finally {
          redirectToLogin();
        }
      },
    });
  }

  async function navigateTo(view, filters = null, focusKey = '') {
    closeModal();
    if (filters && state[view] && state[view].filters) {
      Object.assign(state[view].filters, filters);
      state[view].offset = 0;
      state[view].loaded = false;
    }
    await setActiveView(view, { force: Boolean(filters) });
    if (focusKey) {
      const input = document.querySelector(`[data-admin-filter][data-view="${view}"][data-key="${focusKey}"]`);
      if (input) input.focus();
    }
  }

  async function openAuditTarget(targetType, targetId) {
    if (!targetId) return;
    if (targetType === 'user') {
      return navigateTo('users', { q: targetId, status: 'all' });
    }
    if (targetType === 'organization') {
      return navigateTo('organizations', { q: targetId, status: 'all' });
    }
    if (targetType === 'workspace') {
      return navigateTo('workspaces', {
        q: targetId,
        status: 'all',
        plan: 'all',
        organization_id: '',
      });
    }
    if (targetType === 'project') {
      return navigateTo('projects', { q: targetId, status: 'all', workspace_id: '' });
    }
    if (targetType === 'document') {
      return navigateTo('documents', {
        q: targetId,
        status: 'all',
        kind: 'all',
        workspace_id: '',
        project_id: '',
        owner_id: '',
      });
    }
    if (targetType === 'job') {
      return navigateTo('jobs', {
        q: targetId,
        status: 'all',
        kind: 'all',
        workspace_id: '',
      });
    }
    if (targetType === 'workspace_invite' || targetType === 'seat_request') {
      return navigateTo('access', {
        q: targetId,
        kind: 'all',
        status: 'all',
        workspace_id: '',
      });
    }
    if (targetType === 'security') return navigateTo('security');
    return navigateTo('audit', { q: targetId, action: '', target_type: targetType || '' });
  }

  function resetFilters(view) {
    if (!DIRECTORY_FILTER_DEFAULTS[view]) return;
    state[view].filters = { ...DIRECTORY_FILTER_DEFAULTS[view] };
    state[view].offset = 0;
    state[view].loaded = false;
    loadView(view, true).catch((error) => showStatus(error.message, 'error'));
  }

  async function clearListFilter(view, key) {
    if (!state[view] || !state[view].filters || !(key in state[view].filters)) return;
    state[view].filters[key] = ['status', 'kind', 'plan'].includes(key) ? 'all' : '';
    state[view].offset = 0;
    state[view].loaded = false;
    await loadView(view, true);
    if (key === 'q') {
      const input = document.querySelector(`[data-admin-filter][data-view="${view}"][data-key="q"]`);
      if (input) input.focus({ preventScroll: true });
    }
  }

  function scheduleFilterLoad(view, key = '') {
    const previous = state.searchTimers.get(view);
    window.clearTimeout(previous);
    const timer = window.setTimeout(async () => {
      const activeInput = document.activeElement;
      const preserveFocus = activeInput
        && activeInput.matches(`[data-admin-filter][data-view="${view}"][data-key="${key}"]`);
      const selectionStart = preserveFocus && typeof activeInput.selectionStart === 'number'
        ? activeInput.selectionStart
        : null;
      const selectionEnd = preserveFocus && typeof activeInput.selectionEnd === 'number'
        ? activeInput.selectionEnd
        : null;
      state[view].offset = 0;
      state[view].loaded = false;
      try {
        await loadView(view, true);
        if (preserveFocus) {
          const nextInput = document.querySelector(`[data-admin-filter][data-view="${view}"][data-key="${key}"]`);
          if (nextInput) {
            nextInput.focus({ preventScroll: true });
            if (selectionStart != null && typeof nextInput.setSelectionRange === 'function') {
              nextInput.setSelectionRange(selectionStart, selectionEnd == null ? selectionStart : selectionEnd);
            }
          }
        }
      } catch (error) {
        showStatus(error.message || 'Filter failed.', 'error');
      }
    }, SEARCH_DELAY_MS);
    state.searchTimers.set(view, timer);
  }

  async function handleAction(button) {
    const action = button.dataset.adminAction;
    const id = button.dataset.id || '';
    switch (action) {
      case 'retry-view':
        await loadView(button.dataset.view, true);
        break;
      case 'open-users':
        await navigateTo('users', null, 'q');
        break;
      case 'open-organizations':
        await navigateTo('organizations');
        break;
      case 'open-workspaces':
        await navigateTo('workspaces');
        break;
      case 'open-projects':
        await navigateTo('projects');
        break;
      case 'open-documents':
        await navigateTo('documents');
        break;
      case 'open-jobs':
        await navigateTo('jobs');
        break;
      case 'open-access':
        await navigateTo('access');
        break;
      case 'open-audit':
        await navigateTo('audit');
        break;
      case 'open-security':
        await navigateTo('security');
        break;
      case 'open-maturity':
        await navigateTo('maturity');
        break;
      case 'open-parity':
        await navigateTo('parity');
        break;
      case 'open-coverage':
        await navigateTo('coverage');
        break;
      case 'review-disabled-users':
        await navigateTo('users', { q: '', status: 'disabled' });
        break;
      case 'review-failed-jobs':
        await navigateTo('jobs', { q: '', status: 'failed', kind: 'all', workspace_id: '' });
        break;
      case 'review-trashed-documents':
        await navigateTo('documents', {
          q: '',
          status: 'trashed',
          kind: 'all',
          workspace_id: '',
          project_id: '',
          owner_id: '',
        });
        break;
      case 'review-pending-access':
        await navigateTo('access', { q: '', kind: 'all', status: 'pending', workspace_id: '' });
        break;
      case 'review-pending-invites':
        await navigateTo('access', { q: '', kind: 'workspace_invite', status: 'pending', workspace_id: '' });
        break;
      case 'review-pending-seats':
        await navigateTo('access', { q: '', kind: 'seat_request', status: 'pending', workspace_id: '' });
        break;
      case 'review-expired-access':
        await navigateTo('access', { q: '', kind: 'all', status: 'expired', workspace_id: '' });
        break;
      case 'open-user-detail':
        await openUserDetail(id);
        break;
      case 'edit-user':
        closeModal();
        openEditUser(id);
        break;
      case 'disable-user':
        closeModal();
        openDisableUser(id);
        break;
      case 'enable-user':
        closeModal();
        openEnableUser(id);
        break;
      case 'revoke-user-sessions':
        closeModal();
        openRevokeUserSessions(id);
        break;
      case 'open-organization-detail':
        await openOrganizationDetail(id);
        break;
      case 'return-organization-detail':
        closeModal();
        await openOrganizationDetail(id);
        break;
      case 'edit-organization':
        closeModal();
        openEditOrganization(id);
        break;
      case 'delete-organization':
        closeModal();
        openOrganizationLifecycle(id, false);
        break;
      case 'restore-organization':
        closeModal();
        openOrganizationLifecycle(id, true);
        break;
      case 'organization-owner':
      case 'organization-member-user':
        await navigateTo('users', { q: id, status: 'all' });
        break;
      case 'organization-workspaces':
        await navigateTo('workspaces', {
          q: '',
          status: 'all',
          plan: 'all',
          organization_id: id,
        });
        break;
      case 'open-workspace-detail':
        openWorkspaceDetail(id);
        break;
      case 'return-workspace-detail':
        closeModal();
        openWorkspaceDetail(id);
        break;
      case 'edit-workspace':
        closeModal();
        openEditWorkspace(id);
        break;
      case 'delete-workspace':
        closeModal();
        openWorkspaceDeletion(id, false);
        break;
      case 'restore-workspace':
        closeModal();
        openWorkspaceDeletion(id, true);
        break;
      case 'workspace-documents':
        await navigateTo('documents', {
          q: '',
          status: 'all',
          kind: 'all',
          workspace_id: id,
          project_id: '',
          owner_id: '',
        });
        break;
      case 'workspace-projects':
        await navigateTo('projects', { q: '', status: 'all', workspace_id: id });
        break;
      case 'workspace-access':
        await navigateTo('access', { q: '', kind: 'all', status: 'all', workspace_id: id });
        break;
      case 'workspace-organization':
        await navigateTo('organizations', { q: id, status: 'all' });
        break;
      case 'workspace-jobs':
        await navigateTo('jobs', {
          q: '',
          status: 'all',
          kind: 'all',
          workspace_id: id,
        });
        break;
      case 'open-workspace-by-id':
        await navigateTo('workspaces', { q: id, status: 'all', plan: 'all', organization_id: '' });
        break;
      case 'clear-workspace-scope':
        state.workspaces.filters.organization_id = '';
        state.workspaces.offset = 0;
        state.workspaces.loaded = false;
        await loadWorkspaces(true);
        break;
      case 'open-project-detail':
        await openProjectDetail(id);
        break;
      case 'edit-project':
        closeModal();
        openEditProject(id);
        break;
      case 'archive-project':
        closeModal();
        openProjectArchive(id, true);
        break;
      case 'unarchive-project':
        closeModal();
        openProjectArchive(id, false);
        break;
      case 'delete-project':
        closeModal();
        openProjectLifecycle(id, false);
        break;
      case 'restore-project':
        closeModal();
        openProjectLifecycle(id, true);
        break;
      case 'project-workspace':
        await navigateTo('workspaces', { q: id, status: 'all', plan: 'all', organization_id: '' });
        break;
      case 'project-documents':
        await navigateTo('documents', {
          q: '',
          status: 'all',
          kind: 'all',
          workspace_id: '',
          project_id: id,
          owner_id: '',
        });
        break;
      case 'project-member-user':
        await navigateTo('users', { q: id, status: 'all' });
        break;
      case 'clear-project-scope':
        state.projects.filters.workspace_id = '';
        state.projects.offset = 0;
        state.projects.loaded = false;
        await loadProjects(true);
        break;
      case 'open-document-detail':
        openDocumentDetail(id);
        break;
      case 'edit-document':
        closeModal();
        openEditDocument(id);
        break;
      case 'trash-document':
        closeModal();
        openDocumentLifecycle(id, false);
        break;
      case 'restore-document':
        closeModal();
        openDocumentLifecycle(id, true);
        break;
      case 'document-workspace':
        await navigateTo('workspaces', { q: id, status: 'all', plan: 'all', organization_id: '' });
        break;
      case 'document-owner':
        await navigateTo('users', { q: id, status: 'all' });
        break;
      case 'document-project':
        await navigateTo('projects', { q: id, status: 'all', workspace_id: '' });
        break;
      case 'return-document-detail':
        closeModal();
        openDocumentDetail(id);
        break;
      case 'open-document-by-id':
        await navigateTo('documents', {
          q: id,
          status: 'all',
          kind: 'all',
          workspace_id: '',
          project_id: '',
          owner_id: '',
        });
        break;
      case 'clear-document-scope':
        state.documents.filters.workspace_id = '';
        state.documents.filters.project_id = '';
        state.documents.filters.owner_id = '';
        state.documents.offset = 0;
        state.documents.loaded = false;
        await loadDocuments(true);
        break;
      case 'open-job-detail':
        openJobDetail(id);
        break;
      case 'return-job-detail':
        closeModal();
        openJobDetail(id);
        break;
      case 'delete-job':
        closeModal();
        openDeleteJob(id);
        break;
      case 'job-workspace':
        await navigateTo('workspaces', { q: id, status: 'all', plan: 'all', organization_id: '' });
        break;
      case 'job-document':
        await navigateTo('documents', {
          q: id,
          status: 'all',
          kind: 'all',
          workspace_id: '',
          project_id: '',
          owner_id: '',
        });
        break;
      case 'clear-job-scope':
        state.jobs.filters.workspace_id = '';
        state.jobs.offset = 0;
        state.jobs.loaded = false;
        await loadJobs(true);
        break;
      case 'open-access-detail':
        openAccessDetail(id);
        break;
      case 'cancel-access-invite':
        closeModal();
        openCancelAccessInvite(id);
        break;
      case 'approve-seat-request':
        closeModal();
        openSeatDecision(id, true);
        break;
      case 'deny-seat-request':
        closeModal();
        openSeatDecision(id, false);
        break;
      case 'access-workspace':
        await navigateTo('workspaces', { q: id, status: 'all', plan: 'all', organization_id: '' });
        break;
      case 'access-user':
        await navigateTo('users', { q: id, status: 'all' });
        break;
      case 'clear-access-scope':
        state.access.filters.workspace_id = '';
        state.access.offset = 0;
        state.access.loaded = false;
        await loadAccess(true);
        break;
      case 'open-audit-detail':
        openAuditDetail(id);
        break;
      case 'open-audit-target':
        closeModal();
        await openAuditTarget(button.dataset.targetType || '', button.dataset.targetId || '');
        break;
      case 'security-operation':
        openSecurityOperation(button.dataset.operation);
        break;
      case 'reset-filters':
        resetFilters(button.dataset.view);
        break;
      case 'clear-list-filter':
        await clearListFilter(button.dataset.view, button.dataset.key);
        break;
      case 'page-list': {
        const view = button.dataset.view;
        const direction = Number(button.dataset.direction || 0);
        if (!state[view] || !direction) break;
        state[view].offset = Math.max(0, state[view].offset + (direction * state[view].limit));
        state[view].loaded = false;
        await loadView(view, true);
        break;
      }
      case 'copy-value':
        try {
          await navigator.clipboard.writeText(button.dataset.value || '');
          showToast('Copied to clipboard.', 'success');
        } catch {
          showToast('Clipboard access was unavailable.', 'error');
        }
        break;
      default:
        break;
    }
  }

  function bindEvents() {
    if (el.quickActionShortcut) {
      const isApplePlatform = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
      el.quickActionShortcut.textContent = isApplePlatform ? '⌘K' : 'Ctrl K';
    }
    if (el.navToggle) {
      el.navToggle.addEventListener('click', () => {
        setNavigationOpen(!el.app.classList.contains('is-nav-open'));
      });
    }
    if (el.navClose) {
      el.navClose.addEventListener('click', () => setNavigationOpen(false, { restoreFocus: true }));
    }
    if (el.navBackdrop) {
      el.navBackdrop.addEventListener('click', () => setNavigationOpen(false, { restoreFocus: true }));
    }
    if (typeof compactNavigation.addEventListener === 'function') {
      compactNavigation.addEventListener('change', syncNavigationMode);
    } else if (typeof compactNavigation.addListener === 'function') {
      compactNavigation.addListener(syncNavigationMode);
    }
    syncNavigationMode();

    el.quickActionButton.addEventListener('click', () => {
      if (state.activeView === 'parity' && state.parityOpsDashboard) {
        state.parityOpsDashboard.sendSelectedToCurrentChat().catch((error) => {
          showStatus(error.message || 'Could not prepare the selected parity task.', 'error');
        });
        return;
      }
      openQuickActions();
    });
    el.lockButton.addEventListener('click', openLogoutConfirmation);
    el.refreshButton.addEventListener('click', async () => {
      el.refreshButton.disabled = true;
      showStatus('');
      try {
        await loadView(state.activeView, true);
        if (state.activeView !== 'maturity') {
          showToast(`${VIEW_META[state.activeView].title} refreshed.`, 'success');
        }
      } catch (error) {
        showStatus(error.message || 'Refresh failed.', 'error');
      } finally {
        el.refreshButton.disabled = false;
      }
    });

    el.navItems.forEach((item) => {
      item.addEventListener('click', () => {
        setNavigationOpen(false, { restoreFocus: compactNavigation.matches });
        setActiveView(item.dataset.adminView).catch((error) => {
          showStatus(error.message || 'Could not open admin view.', 'error');
        });
      });
    });

    document.addEventListener('click', (event) => {
      const close = event.target.closest('[data-admin-modal-close]');
      if (close) {
        closeModal();
        return;
      }
      const action = event.target.closest('[data-admin-action]');
      if (!action) return;
      handleAction(action).catch((error) => {
        showStatus(error.message || 'Admin action failed.', 'error');
        showToast(error.message || 'Admin action failed.', 'error');
      });
    });

    document.addEventListener('input', (event) => {
      const input = event.target.closest('input[data-admin-filter]');
      if (!input) return;
      const view = input.dataset.view;
      const key = input.dataset.key;
      if (!state[view] || !state[view].filters || !(key in state[view].filters)) return;
      state[view].filters[key] = input.value;
      scheduleFilterLoad(view, key);
    });

    document.addEventListener('change', (event) => {
      const select = event.target.closest('select[data-admin-filter]');
      if (!select) return;
      const view = select.dataset.view;
      const key = select.dataset.key;
      if (!state[view] || !state[view].filters || !(key in state[view].filters)) return;
      state[view].filters[key] = select.value;
      state[view].offset = 0;
      state[view].loaded = false;
      loadView(view, true).catch((error) => showStatus(error.message || 'Filter failed.', 'error'));
    });

    el.modalForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!state.modal.onSubmit || state.modal.submitting) return;
      state.modal.submitting = true;
      showModalError('');
      const submit = document.getElementById('adminModalSubmit');
      if (submit) {
        submit.disabled = true;
        submit.textContent = 'Working…';
      }
      try {
        await state.modal.onSubmit(new FormData(el.modalForm));
        closeModal();
      } catch (error) {
        showModalError(error.message || 'The operation failed.');
      } finally {
        state.modal.submitting = false;
        if (submit && document.body.contains(submit)) {
          submit.disabled = false;
          submit.textContent = state.modal.submitLabel || 'Continue';
        }
      }
    });

    el.modal.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeModal();
    });
    el.modal.addEventListener('click', (event) => {
      if (event.target === el.modal) closeModal();
    });

    window.addEventListener('hashchange', () => {
      setActiveView(resolveViewFromHash(), { updateHash: false }).catch((error) => {
        showStatus(error.message || 'Could not open admin view.', 'error');
      });
    });

    document.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openQuickActions();
        return;
      }
      if (event.key === 'Escape' && el.app.classList.contains('is-nav-open')) {
        event.preventDefault();
        setNavigationOpen(false, { restoreFocus: true });
        return;
      }
    });
  }

  function startMaturityDashboard() {
    try {
      if (!window.ProductMaturityDashboard || typeof window.ProductMaturityDashboard.create !== 'function') {
        throw new Error('Product maturity dashboard failed to load.');
      }
      state.maturityDashboard = window.ProductMaturityDashboard.create({
        apiBase: FIGMA_API_BASE,
        converterBase: window.location.origin,
        evidenceBase: window.FIGMA_PARITY_OPS_BASE || 'http://127.0.0.1:8125',
        catalogHeaders: state.session.access_token
          ? { 'X-Figma-Admin-Session': state.session.access_token }
          : {},
      });
      state.maturityDashboard.start();
    } catch (error) {
      const inlineStatus = document.getElementById('maturityInlineStatus');
      if (inlineStatus) {
        inlineStatus.hidden = false;
        inlineStatus.className = 'maturity-inline-status is-error';
        inlineStatus.textContent = error.message || 'Product maturity dashboard failed to start.';
      }
    }
  }

  function startCoverageDashboard() {
    try {
      if (!window.ParityCoverageDashboard || typeof window.ParityCoverageDashboard.create !== 'function') {
        throw new Error('Parity coverage dashboard failed to load.');
      }
      state.coverageDashboard = window.ParityCoverageDashboard.create({
        containerId: 'parityCoverageConsole',
        apiBase: window.location.origin,
        apiPath: '/api/admin/parity-corpus',
        headers: state.session.access_token
          ? { 'X-Figma-Admin-Session': state.session.access_token }
          : {},
        onError: (message) => showStatus(message, 'error'),
      });
      return state.coverageDashboard.start();
    } catch (error) {
      const container = document.getElementById('parityCoverageConsole');
      if (container) {
        container.innerHTML = errorPanel('coverage', error.message || 'Parity coverage dashboard failed to start.');
      }
      return Promise.resolve(false);
    }
  }

  async function startParityOpsDashboard() {
    const navItem = document.getElementById('parityOpsNavItem');
    try {
      if (!window.ParityOpsDashboard || typeof window.ParityOpsDashboard.create !== 'function') {
        return false;
      }
      state.parityOpsDashboard = window.ParityOpsDashboard.create({
        containerId: 'parityOpsConsole',
        baseUrl: window.FIGMA_PARITY_OPS_BASE || 'http://127.0.0.1:8125',
      });
      const available = await state.parityOpsDashboard.start();
      if (navItem) navItem.hidden = !available;
      if (available && state.activeView === 'parity') {
        setButtonLabel(el.quickActionButton, state.parityOpsDashboard.currentChatActionLabel());
      }
      if (!available && window.location.hash === '#parity') {
        window.history.replaceState(null, '', '#overview');
      }
      return available;
    } catch {
      if (navItem) navItem.hidden = true;
      state.parityOpsDashboard = null;
      return false;
    }
  }

  function startSettingsDashboard() {
    if (!window.AdminSettingsDashboard || typeof window.AdminSettingsDashboard.create !== 'function') {
      return;
    }
    state.settingsDashboard = window.AdminSettingsDashboard.create({
      containerId: 'settingsConsole',
      request: apiJson,
      notify: showToast,
      setStatus: showStatus,
      apiBase: FIGMA_API_BASE,
    });
  }

  async function boot() {
    bindEvents();
    if (!state.session) {
      redirectToLogin();
      return;
    }
    try {
      await loadSession();
      showStage();
      setConnectionState('Operations API connected', 'live');
    } catch (error) {
      showStatus(error.message || 'Admin session failed.', 'error');
      redirectToLogin();
      return;
    }
    startMaturityDashboard();
    await startCoverageDashboard();
    startSettingsDashboard();
    await startParityOpsDashboard();
    await setActiveView(resolveViewFromHash(), { updateHash: false });
  }

  boot();
})();
