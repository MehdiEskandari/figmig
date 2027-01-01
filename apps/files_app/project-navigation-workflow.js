(function installProjectNavigationWorkflow(globalScope) {
  const SORT_OPTIONS = Object.freeze([
    Object.freeze({ value: 'alphabetical', label: 'Alphabetical' }),
    Object.freeze({ value: 'last-modified', label: 'Last modified' }),
  ]);
  const ALPHABETICAL_ORDER_OPTIONS = Object.freeze([
    Object.freeze({ value: 'a-z', label: 'A-Z' }),
    Object.freeze({ value: 'z-a', label: 'Z-A' }),
  ]);
  const MODIFIED_ORDER_OPTIONS = Object.freeze([
    Object.freeze({ value: 'oldest-first', label: 'Oldest first' }),
    Object.freeze({ value: 'newest-first', label: 'Newest first' }),
  ]);
  const DRAFTS_SORT_OPTIONS = Object.freeze([
    Object.freeze({ value: 'alphabetical', label: 'Alphabetical' }),
    Object.freeze({ value: 'date-created', label: 'Date created' }),
    Object.freeze({ value: 'last-modified', label: 'Last modified' }),
  ]);

  function normalizeProjectSortState(prefs = {}) {
    const sort = prefs.projectSort === 'Alphabetical'
      ? 'Alphabetical'
      : 'Last modified';
    const allowedOrders = sort === 'Alphabetical'
      ? ['A-Z', 'Z-A']
      : ['Oldest first', 'Newest first'];
    const order = allowedOrders.includes(prefs.projectOrder)
      ? prefs.projectOrder
      : allowedOrders[sort === 'Alphabetical' ? 0 : 1];
    return { sort, order };
  }

  function allProjectsSortConfigForState(state = {}) {
    const normalized = normalizeProjectSortState({
      projectSort: state.sort,
      projectOrder: state.order,
    });
    const orderOptions = normalized.sort === 'Alphabetical'
      ? ALPHABETICAL_ORDER_OPTIONS
      : MODIFIED_ORDER_OPTIONS;
    return {
      kind: 'menu',
      ariaLabel: normalized.sort,
      groups: [
        { stateKey: 'sort', title: 'Sort by', options: SORT_OPTIONS },
        { stateKey: 'order', title: 'Order', options: orderOptions },
      ],
    };
  }

  function normalizeDraftsSortState(prefs = {}) {
    const validSorts = ['Alphabetical', 'Date created', 'Last modified'];
    const sort = validSorts.includes(prefs.draftsSort)
      ? prefs.draftsSort
      : 'Last modified';
    const allowedOrders = sort === 'Alphabetical'
      ? ['A-Z', 'Z-A']
      : ['Oldest first', 'Newest first'];
    const order = allowedOrders.includes(prefs.draftsOrder)
      ? prefs.draftsOrder
      : allowedOrders[sort === 'Alphabetical' ? 0 : 1];
    return { sort, order };
  }

  function draftsSortConfigForState(state = {}) {
    const normalized = normalizeDraftsSortState({
      draftsSort: state.sort,
      draftsOrder: state.order,
    });
    return {
      kind: 'menu',
      ariaLabel: normalized.sort,
      groups: [
        { stateKey: 'sort', title: 'Sort by', options: DRAFTS_SORT_OPTIONS },
        {
          stateKey: 'order',
          title: 'Order',
          options: normalized.sort === 'Alphabetical'
            ? ALPHABETICAL_ORDER_OPTIONS
            : MODIFIED_ORDER_OPTIONS,
        },
      ],
    };
  }

  function sortProjects(projects, state = {}) {
    if (!Array.isArray(projects)) return [];
    const normalized = normalizeProjectSortState({
      projectSort: state.sort,
      projectOrder: state.order,
    });
    const direction = normalized.order === 'Oldest first' || normalized.order === 'A-Z'
      ? 1
      : -1;
    return projects.slice().sort((a, b) => {
      let comparison = 0;
      if (normalized.sort === 'Alphabetical') {
        comparison = String(a?.name || '').localeCompare(String(b?.name || ''));
      } else {
        comparison = (Date.parse(a?.updated_at || a?.updatedAt || '') || 0)
          - (Date.parse(b?.updated_at || b?.updatedAt || '') || 0);
      }
      if (comparison === 0) {
        comparison = String(a?.id || '').localeCompare(String(b?.id || ''));
      }
      return direction * comparison;
    });
  }

  function sortTrashedProjects(projects) {
    if (!Array.isArray(projects)) return [];
    return projects.slice().sort((a, b) => {
      const dateComparison = (Date.parse(b?.deleted_at || b?.deletedAt || '') || 0)
        - (Date.parse(a?.deleted_at || a?.deletedAt || '') || 0);
      if (dateComparison !== 0) return dateComparison;
      return String(b?.id || '').localeCompare(String(a?.id || ''));
    });
  }

  function trashedProjectDateLabel(iso, nowMs = Date.now()) {
    const timestamp = Date.parse(iso || '');
    if (!Number.isFinite(timestamp)) return 'Date trashed unavailable';
    const delta = Math.max(0, Number(nowMs) - timestamp) / 1000;
    const format = (value, unit) => `Trashed ${value} ${unit}${value === 1 ? '' : 's'} ago`;
    if (delta < 60) return format(Math.floor(delta), 'second');
    if (delta < 3600) return format(Math.floor(delta / 60), 'minute');
    if (delta < 86400) return format(Math.floor(delta / 3600), 'hour');
    if (delta < 86400 * 30) return format(Math.floor(delta / 86400), 'day');
    if (delta < 86400 * 365) return format(Math.floor(delta / (86400 * 30)), 'month');
    return format(Math.floor(delta / (86400 * 365)), 'year');
  }

  function syntheticProjectTrashFixture({ hostname, search, nowMs = Date.now() } = {}) {
    const localHost = hostname === '127.0.0.1' || hostname === 'localhost';
    const params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
    if (!localHost || params.get('projectTrashFixture') !== '1') return null;
    const role = params.get('projectTrashFixtureRole') === 'viewer' ? 'viewer' : 'owner';
    return {
      role,
      projects: [
        {
          id: 'fixture-trash-newer',
          workspace_id: 'fixture-workspace',
          name: 'Synthetic newer project',
          deleted_at: new Date(nowMs - 60 * 60 * 1000).toISOString(),
        },
        {
          id: 'fixture-trash-older',
          workspace_id: 'fixture-workspace',
          name: 'Synthetic older project',
          deleted_at: new Date(nowMs - 2 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
    };
  }

  function isSyntheticTrashedProjectId(projectId) {
    return /^fixture-trash-(?:newer|older)$/.test(String(projectId || ''));
  }

  function projectStarPresentation(project, starredProjectIds) {
    const projectId = String(project?.id || '');
    const isStarred = Boolean(projectId && starredProjectIds?.has?.(projectId));
    return {
      isStarred,
      label: isStarred ? 'Remove from sidebar' : 'Add to sidebar',
    };
  }

  const api = Object.freeze({
    allProjectsSortConfig: allProjectsSortConfigForState(),
    allProjectsSortConfigForState,
    draftsSortConfig: draftsSortConfigForState(),
    draftsSortConfigForState,
    normalizeDraftsSortState,
    normalizeProjectSortState,
    projectStarPresentation,
    sortProjects,
    sortTrashedProjects,
    syntheticProjectTrashFixture,
    trashedProjectDateLabel,
    isSyntheticTrashedProjectId,
  });

  globalScope.FigmaFilesProjectNavigation = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
