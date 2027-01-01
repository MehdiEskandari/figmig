(function () {
  'use strict';

  const CATALOG_URL = './product-maturity.json';
  const DEFAULT_CATALOG_REFRESH_MS = 15000;
  const DEFAULT_HEALTH_REFRESH_MS = 30000;
  const DEFAULT_EVIDENCE_REFRESH_MS = 5000;
  const HEALTH_TIMEOUT_MS = 6500;
  const CAPABILITY_PAGE_SIZE = 8;
  const VALIDATION_LABELS = Object.freeze({
    passing: 'Passing',
    failing: 'Failing',
    blocked: 'Blocked',
    warning: 'Warning',
    unknown: 'Unknown',
  });

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function icon(name) {
    return window.AdminIcons && typeof window.AdminIcons.svg === 'function'
      ? window.AdminIcons.svg(name)
      : '';
  }

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, Number(value) || 0));
  }

  function formatDateOnly(value) {
    if (!value) return '—';
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(date);
  }

  function formatTime(value) {
    if (!value) return '—';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  }

  function formatDuration(seconds) {
    const amount = Math.max(0, Number(seconds) || 0);
    if (amount < 60) return `${Math.round(amount)}s`;
    if (amount < 3600) return `${Math.floor(amount / 60)}m ${Math.round(amount % 60)}s`;
    const hours = Math.floor(amount / 3600);
    const minutes = Math.floor((amount % 3600) / 60);
    if (hours < 24) return `${hours}h ${minutes}m`;
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h`;
  }

  function freshnessLabel(days) {
    if (days == null) return 'Verification date is invalid';
    if (days === 0) return 'Verified today';
    if (days === 1) return 'Verified yesterday';
    return `Verified ${days} days ago`;
  }

  function healthTone(value) {
    const normalized = String(value || '').toLowerCase();
    if (['ok', 'ready', 'online', 'passing'].includes(normalized)) return 'ok';
    if (['degraded', 'skipped', 'warning', 'blocked'].includes(normalized)) return 'warning';
    if (['fail', 'failing', 'offline', 'not-ready'].includes(normalized)) return 'fail';
    return 'unknown';
  }

  function statusTone(value) {
    const normalized = String(value || '').toLowerCase();
    if (normalized === 'operational') return 'operational';
    if (normalized === 'substantial') return 'substantial';
    if (normalized === 'partial') return 'partial';
    if (normalized === 'shell') return 'shell';
    if (normalized === 'unavailable') return 'unavailable';
    return 'unverified';
  }

  function createDashboard(options = {}) {
    const model = window.ProductMaturityModel;
    if (!model || typeof model.calculateMaturity !== 'function') {
      throw new Error('Product maturity model is unavailable.');
    }

    const apiBase = String(options.apiBase || 'http://127.0.0.1:8080').replace(/\/+$/, '');
    const converterBase = String(options.converterBase || window.location.origin).replace(/\/+$/, '');
    const evidenceBase = String(options.evidenceBase || 'http://127.0.0.1:8125').replace(/\/+$/, '');
    const catalogHeaders = new Headers(options.catalogHeaders || {});
    catalogHeaders.set('Accept', 'application/json');
    const state = {
      catalog: null,
      report: null,
      selectedGoalId: 'figma',
      query: '',
      status: 'all',
      visibleCapabilityCount: CAPABILITY_PAGE_SIZE,
      catalogLoading: false,
      catalogError: '',
      catalogPromise: null,
      catalogLoadedAt: null,
      nextCatalogRefreshAt: null,
      catalogTimer: null,
      healthLoading: false,
      healthError: '',
      healthPromise: null,
      health: null,
      healthTimer: null,
      evidence: null,
      measurement: null,
      evidenceLoading: false,
      evidenceError: '',
      measurementError: '',
      evidencePromise: null,
      evidenceTimer: null,
      reviewSignature: '',
      clockTimer: null,
      statusTimer: null,
      started: false,
      stopped: false,
    };

    const el = {
      scoreCards: document.getElementById('maturityScoreCards'),
      measurementCards: document.getElementById('maturityMeasurementCards'),
      refreshEvidenceButton: document.getElementById('maturityRefreshEvidenceButton'),
      goalTabs: document.getElementById('maturityGoalTabs'),
      capabilityTitle: document.getElementById('maturityCapabilityTitle'),
      capabilityDescription: document.getElementById('maturityCapabilityDescription'),
      capabilityToolbar: document.getElementById('maturityCapabilityToolbar'),
      capabilitySearch: document.getElementById('maturityCapabilitySearch'),
      capabilitySearchClear: document.getElementById('maturityCapabilitySearchClear'),
      statusFilter: document.getElementById('maturityStatusFilter'),
      capabilityFiltersReset: document.getElementById('maturityCapabilityFiltersReset'),
      capabilityFilterStatus: document.getElementById('maturityCapabilityFilterStatus'),
      capabilityList: document.getElementById('maturityCapabilityList'),
      blockerList: document.getElementById('maturityBlockerList'),
      validationSummary: document.getElementById('maturityValidationSummary'),
      automationState: document.getElementById('maturityAutomationState'),
      validationList: document.getElementById('maturityValidationList'),
      methodology: document.getElementById('maturityMethodology'),
      exactParity: document.getElementById('maturityExactParity'),
      measurementCoverage: document.getElementById('maturityMeasurementCoverage'),
      verifiedDate: document.getElementById('maturityVerifiedDate'),
      freshness: document.getElementById('maturityFreshness'),
      liveBadge: document.getElementById('maturityLiveBadge'),
      refreshCountdown: document.getElementById('maturityRefreshCountdown'),
      inlineStatus: document.getElementById('maturityInlineStatus'),
      evidenceNotice: document.getElementById('maturityEvidenceNotice'),
      healthUpdated: document.getElementById('maturityHealthUpdated'),
      healthSummary: document.getElementById('maturityHealthSummary'),
      healthDependencies: document.getElementById('maturityHealthDependencies'),
      sidebarLiveState: document.getElementById('adminSidebarLiveState'),
    };

    function selectedGoal() {
      if (!state.report) return null;
      return state.report.goals.find((goal) => goal.id === state.selectedGoalId)
        || state.report.goals[0]
        || null;
    }

    function showInlineStatus(message, tone = '') {
      window.clearTimeout(state.statusTimer);
      if (!message) {
        el.inlineStatus.hidden = true;
        el.inlineStatus.className = 'maturity-inline-status';
        el.inlineStatus.textContent = '';
        return;
      }
      el.inlineStatus.hidden = false;
      el.inlineStatus.className = `maturity-inline-status${tone ? ` is-${tone}` : ''}`;
      el.inlineStatus.textContent = message;
      if (tone === 'success') {
        state.statusTimer = window.setTimeout(() => showInlineStatus(''), 3200);
      }
    }

    function scheduleCatalogRefresh(delay) {
      window.clearTimeout(state.catalogTimer);
      if (state.stopped) return;
      const refreshDelay = Math.max(5000, Number(delay) || DEFAULT_CATALOG_REFRESH_MS);
      state.nextCatalogRefreshAt = Date.now() + refreshDelay;
      state.catalogTimer = window.setTimeout(() => {
        refreshCatalog().catch(() => {});
      }, refreshDelay);
    }

    function scheduleHealthRefresh(delay) {
      window.clearTimeout(state.healthTimer);
      if (state.stopped) return;
      const refreshDelay = Math.max(10000, Number(delay) || DEFAULT_HEALTH_REFRESH_MS);
      state.healthTimer = window.setTimeout(() => {
        refreshHealth().catch(() => {});
      }, refreshDelay);
    }

    function scheduleEvidenceRefresh(delay = DEFAULT_EVIDENCE_REFRESH_MS) {
      window.clearTimeout(state.evidenceTimer);
      if (state.stopped) return;
      const refreshDelay = Math.max(2000, Number(delay) || DEFAULT_EVIDENCE_REFRESH_MS);
      state.evidenceTimer = window.setTimeout(() => {
        refreshEvidence().catch(() => {});
      }, refreshDelay);
    }

    async function fetchWithTimeout(url, init = {}) {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
      const startedAt = performance.now();
      try {
        const response = await fetch(url, {
          ...init,
          cache: 'no-store',
          signal: controller.signal,
        });
        const text = await response.text();
        let payload = null;
        if (text) {
          try {
            payload = JSON.parse(text);
          } catch {
            payload = text.trim();
          }
        }
        return {
          ok: response.ok,
          statusCode: response.status,
          payload,
          latencyMs: Math.round(performance.now() - startedAt),
        };
      } finally {
        window.clearTimeout(timeout);
      }
    }

    function settledValue(result) {
      if (result.status === 'fulfilled') return result.value;
      const message = result.reason && result.reason.name === 'AbortError'
        ? `Timed out after ${Math.round(HEALTH_TIMEOUT_MS / 1000)}s`
        : (result.reason && result.reason.message) || 'Request failed';
      return {
        ok: false,
        statusCode: 0,
        payload: message,
        latencyMs: null,
        transportError: true,
      };
    }

    function effectiveCatalog() {
      if (!state.catalog) return null;
      const catalog = JSON.parse(JSON.stringify(state.catalog));
      if (state.evidence?.available && Array.isArray(state.evidence.checks)) {
        if (!catalog.validation || typeof catalog.validation !== 'object') {
          catalog.validation = { label: 'Automatic validation evidence', checks: [] };
        }
        catalog.validation.checks = state.evidence.checks;
      }
      return catalog;
    }

    function recalculateReport() {
      const catalog = effectiveCatalog();
      if (!catalog) return null;
      state.report = model.calculateMaturity(catalog);
      return state.report;
    }

    function renderMeasurement() {
      if (!el.measurementCards) return;
      const measurement = state.measurement;
      if (!measurement) {
        if (el.exactParity) el.exactParity.textContent = 'Not scored';
        if (el.measurementCoverage) el.measurementCoverage.textContent = '0% ready';
        el.measurementCards.innerHTML = `
          <article class="maturity-loading-card${state.measurementError ? ' is-error' : ''}">
            <strong>${escapeHtml(state.measurementError ? 'Proof-gated measurement unavailable' : 'Loading proof-gated metrics…')}</strong>
            ${state.measurementError ? `<span>${escapeHtml(state.measurementError)}</span>` : ''}
          </article>
        `;
        if (el.refreshEvidenceButton) {
          el.refreshEvidenceButton.disabled = !!state.evidence?.running;
          el.refreshEvidenceButton.textContent = state.evidence?.running ? 'Checks are running' : 'Run fresh checks';
        }
        return;
      }

      const exact = measurement.exactParity || {};
      const inventory = measurement.inventory || {};
      const proof = measurement.proof || {};
      const validation = measurement.validation || {};
      const assessment = measurement.assessment || {};
      const proofIsHistorical = Number(proof.staleMatrixCount) > 0;
      const proofValue = Number(proofIsHistorical
        ? proof.historicalRecordedProofPercent
        : proof.currentRecordedProofPercent) || 0;
      const proofDomain = Array.isArray(proof.domains) ? proof.domains[0] : null;
      const exactTone = exact.available ? 'is-current' : 'is-blocked';
      const validationTone = validation.state === 'passing'
        ? 'is-current'
        : validation.state === 'failing'
          ? 'is-failing'
          : 'is-warning';
      const validationValue = validation.running
        ? 'Running…'
        : `${Number(validation.freshPassing) || 0}/${Number(validation.total) || 0}`;

      if (el.exactParity) el.exactParity.textContent = exact.display || 'Not scored';
      if (el.measurementCoverage) {
        el.measurementCoverage.textContent = `${Number(inventory.measurementReadyCoveragePercent) || 0}% ready`;
      }
      if (el.refreshEvidenceButton) {
        el.refreshEvidenceButton.disabled = !!validation.running;
        el.refreshEvidenceButton.textContent = validation.running ? 'Checks are running' : 'Run fresh checks';
      }

      el.measurementCards.innerHTML = `
        <article class="maturity-truth-card is-primary ${escapeHtml(exactTone)}">
          <div class="maturity-truth-card-head">
            <span>Primary KPI</span>
            <em>${escapeHtml(exact.state || 'unavailable')}</em>
          </div>
          <strong class="${exact.available ? '' : 'is-text'}">${escapeHtml(exact.display || 'Not scored')}</strong>
          <p>${escapeHtml(exact.reason || 'A complete fresh target inventory is required before parity can be scored.')}</p>
          <small>${escapeHtml(exact.scoringRule || 'Only fresh verified atomic rows receive credit.')}</small>
        </article>
        <article class="maturity-truth-card ${Number(inventory.measurementReadyCoveragePercent) >= 100 ? 'is-current' : 'is-warning'}" style="--maturity-truth-progress:${clamp(inventory.measurementReadyCoveragePercent, 0, 100)}%">
          <div class="maturity-truth-card-head">
            <span>Evidence readiness</span>
            <em>Driver</em>
          </div>
          <strong>${escapeHtml(Number(inventory.measurementReadyCoveragePercent) || 0)}%</strong>
          <div class="maturity-truth-progress" aria-label="${escapeHtml(`${Number(inventory.measurementReadyCoveragePercent) || 0}% full-spectrum evidence readiness`)}"><span></span></div>
          <p>Full-spectrum atomic coverage. Missing domains stay in the denominator.</p>
          <dl>
            <div><dt>Atomic ledger coverage</dt><dd>${escapeHtml(Number(inventory.ledgerCoveragePercent) || 0)}%</dd></div>
            <div><dt>Measurement-ready domains</dt><dd>${escapeHtml(inventory.measurementReadyDomains || 0)}/${escapeHtml(inventory.totalDomains || 0)}</dd></div>
          </dl>
        </article>
        <article class="maturity-truth-card ${escapeHtml(validationTone)}" style="--maturity-truth-progress:${clamp(validation.freshCoveragePercent, 0, 100)}%">
          <div class="maturity-truth-card-head">
            <span>Fresh validation</span>
            <em>${escapeHtml(validation.state || 'unavailable')}</em>
          </div>
          <strong class="${validation.running ? 'is-text' : ''}">${escapeHtml(validationValue)}</strong>
          <div class="maturity-truth-progress" aria-label="${escapeHtml(`${Number(validation.freshCoveragePercent) || 0}% of checks are fresh`)}"><span></span></div>
          <p>${escapeHtml(`${Number(validation.freshCheckCount) || 0}/${Number(validation.total) || 0} checks are fresh; the last recorded snapshot had ${Number(validation.recordedPassing) || 0}/${Number(validation.total) || 0} passing.`)}</p>
          <small>${validation.reviewRequired ? escapeHtml(`${validation.reviewCapabilityCount || 0} capability domains have unpublished source changes.`) : 'No unpublished capability review is pending.'}</small>
        </article>
        <article class="maturity-truth-card ${proofIsHistorical ? 'is-warning' : 'is-current'}" style="--maturity-truth-progress:${clamp(proofValue, 0, 100)}%">
          <div class="maturity-truth-card-head">
            <span>${proofIsHistorical ? 'Last audited proof' : 'Current verified floor'}</span>
            <em>${proofIsHistorical ? 'Historical' : 'Current'}</em>
          </div>
          <strong>${escapeHtml(proofValue)}%</strong>
          <div class="maturity-truth-progress" aria-label="${escapeHtml(`${proofValue}% recorded proof floor`)}"><span></span></div>
          <p>${escapeHtml(`${Number(proof.verifiedRows) || 0}/${Number(proof.totalRows) || 0} atomic rows are recorded as verified across ${Number(inventory.ledgerDomains) || 0}/${Number(inventory.totalDomains) || 0} domain ledgers.`)}</p>
          <small>${escapeHtml(`${proofDomain?.checkedAt ? `Audited ${proofDomain.checkedAt}` : 'No audit date'}${proofIsHistorical ? ' · stale evidence does not unlock the exact score' : ''}`)}</small>
        </article>
      `;

      if (assessment.available && el.verifiedDate) {
        el.verifiedDate.title = `${assessment.score}% audited implementation maturity; not measured parity`;
      }
    }

    function renderEvidenceState() {
      const evidence = state.evidence;
      let automationLabel = 'Snapshot only';
      let automationTone = 'is-warning';
      if (state.evidenceLoading && !evidence) {
        automationLabel = 'Connecting';
        automationTone = 'is-running';
      } else if (evidence?.running) {
        automationLabel = `Running ${evidence.activeCheckIds.length || 'all'} checks`;
        automationTone = 'is-running';
      } else if (evidence?.reviewRequired) {
        automationLabel = `${evidence.reviewCapabilityIds.length} reviews pending`;
        automationTone = 'is-warning';
      } else if (evidence?.watching) {
        automationLabel = 'Auto · watching';
        automationTone = 'is-live';
      } else if (evidence?.available) {
        automationLabel = 'Auto · periodic';
        automationTone = 'is-live';
      } else if (state.evidenceError) {
        automationLabel = 'Automation offline';
        automationTone = 'is-error';
      }
      if (el.automationState) {
        el.automationState.className = `maturity-automation-state ${automationTone}`;
        el.automationState.innerHTML = `<i aria-hidden="true"></i>${escapeHtml(automationLabel)}`;
      }

      if (el.evidenceNotice) {
        if (evidence?.running) {
          const labels = evidence.activeCheckIds.join(', ');
          el.evidenceNotice.hidden = false;
          el.evidenceNotice.className = 'maturity-evidence-notice is-running';
          el.evidenceNotice.innerHTML = `
            <strong>Automatic validation is running</strong>
            <span>${escapeHtml(labels || 'The full evidence suite is running in the local sidecar.')} Audited maturity remains at its last publication, and exact parity stays unscored while checks execute.</span>
          `;
        } else if (evidence?.reviewRequired) {
          const capabilityCount = evidence.reviewCapabilityIds.length;
          const pathCount = evidence.changedPaths.length;
          el.evidenceNotice.hidden = false;
          el.evidenceNotice.className = 'maturity-evidence-notice is-warning';
          el.evidenceNotice.innerHTML = `
            <strong>${escapeHtml(`${capabilityCount} capability assessment${capabilityCount === 1 ? '' : 's'} need review`)}</strong>
            <span>${escapeHtml(`${pathCount} watched source path${pathCount === 1 ? '' : 's'} changed. Affected validations rerun automatically; audited maturity remains the last publication, and changed scope cannot unlock exact parity until reviewed.`)}</span>
          `;
        } else if (state.evidenceError) {
          el.evidenceNotice.hidden = false;
          el.evidenceNotice.className = 'maturity-evidence-notice is-error';
          el.evidenceNotice.innerHTML = `
            <strong>Automatic evidence is unavailable</strong>
            <span>${escapeHtml(state.evidenceError)} The checked-in validation snapshot remains visible.</span>
          `;
        } else {
          el.evidenceNotice.hidden = true;
          el.evidenceNotice.className = 'maturity-evidence-notice';
          el.evidenceNotice.textContent = '';
        }
      }

      const reviewSignature = JSON.stringify(evidence?.reviewCapabilityIds || []);
      if (state.report && reviewSignature !== state.reviewSignature) {
        state.reviewSignature = reviewSignature;
        renderCapabilities();
      }
    }

    async function refreshEvidence(options = {}) {
      if (state.evidencePromise) {
        if (!options.manual) return state.evidencePromise;
        await state.evidencePromise.catch(() => {});
      }
      state.evidenceLoading = true;
      state.evidenceError = '';
      state.measurementError = '';
      updateLiveState();
      state.evidencePromise = (async () => {
        if (options.manual) {
          const started = await fetchWithTimeout(`${evidenceBase}/api/maturity/evidence/refresh`, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: '{}',
          });
          if (!started.ok) {
            throw new Error(started.payload?.error || `Automatic evidence refresh failed (${started.statusCode}).`);
          }
        }
        const [response, dashboardResponse] = await Promise.all([
          fetchWithTimeout(`${evidenceBase}/api/maturity/evidence`, {
            headers: { Accept: 'application/json' },
          }),
          fetchWithTimeout(`${evidenceBase}/api/dashboard`, {
            headers: { Accept: 'application/json' },
          }),
        ]);
        if (!response.ok || !response.payload || typeof response.payload !== 'object') {
          throw new Error(response.payload?.error || `Automatic evidence request failed (${response.statusCode || 'offline'}).`);
        }
        state.evidence = response.payload;
        if (dashboardResponse.ok && dashboardResponse.payload?.measurement) {
          state.measurement = dashboardResponse.payload.measurement;
        } else {
          state.measurementError = dashboardResponse.payload?.error
            || `Proof-gated measurement request failed (${dashboardResponse.statusCode || 'offline'}).`;
        }
        recalculateReport();
        renderMeasurement();
        renderValidation();
        renderMethodology();
        renderEvidenceState();
        updateLiveState();
        if (options.manual) {
          showInlineStatus('Automatic evidence refresh started. Results update here as each check completes.', 'success');
        }
        return state.evidence;
      })().catch((error) => {
        state.evidenceError = error.message || 'Automatic evidence service is unavailable.';
        if (!state.measurement) state.measurementError = state.evidenceError;
        renderMeasurement();
        renderEvidenceState();
        updateLiveState();
        throw error;
      }).finally(() => {
        state.evidenceLoading = false;
        state.evidencePromise = null;
        scheduleEvidenceRefresh();
      });
      return state.evidencePromise;
    }

    function normalizeHealth(result, kind) {
      const payload = result.payload;
      if (kind === 'deep') {
        const rawStatus = payload && typeof payload === 'object' ? payload.status : '';
        const tone = healthTone(rawStatus || (result.ok ? 'ok' : 'fail'));
        return {
          tone,
          value: tone === 'ok' ? 'Healthy' : tone === 'warning' ? 'Degraded' : 'Unavailable',
          detail: rawStatus
            ? `Dependency rollup: ${rawStatus}`
            : String(payload || `HTTP ${result.statusCode || 'error'}`),
          latencyMs: result.latencyMs,
          payload: payload && typeof payload === 'object' ? payload : null,
        };
      }
      if (kind === 'ready') {
        const ready = result.ok;
        return {
          tone: ready ? 'ok' : 'fail',
          value: ready ? 'Ready' : 'Not ready',
          detail: typeof payload === 'string'
            ? payload
            : (ready ? 'Cached dependency probe is fresh.' : `HTTP ${result.statusCode || 'error'}`),
          latencyMs: result.latencyMs,
        };
      }
      const status = payload && typeof payload === 'object' ? payload.status : '';
      const online = result.ok && (!status || status === 'ok');
      return {
        tone: online ? 'ok' : 'fail',
        value: online ? 'Online' : 'Offline',
        detail: result.transportError
          ? String(payload)
          : (status ? `Status: ${status}` : `HTTP ${result.statusCode}`),
        latencyMs: result.latencyMs,
        payload: payload && typeof payload === 'object' ? payload : null,
      };
    }

    function renderHealthCard(label, health, note) {
      const latency = Number.isFinite(health.latencyMs) ? `${health.latencyMs} ms` : 'No response';
      return `
        <article class="maturity-health-card is-${escapeHtml(health.tone)}">
          <div class="maturity-health-card-head">
            <span>${escapeHtml(label)}</span>
            <i aria-hidden="true"></i>
          </div>
          <strong>${escapeHtml(health.value)}</strong>
          <p>${escapeHtml(health.detail || note || '')}</p>
          <small>${escapeHtml(latency)}</small>
        </article>
      `;
    }

    function renderHealth() {
      if (!state.health) {
        el.healthSummary.innerHTML = '<article class="maturity-loading-card">Checking API health…</article>';
        el.healthDependencies.innerHTML = '';
        return;
      }
      const health = state.health;
      el.healthUpdated.textContent = `Checked ${formatTime(health.checkedAt)}`;
      el.healthSummary.innerHTML = [
        renderHealthCard('API process', health.api, 'Axum event loop liveness'),
        renderHealthCard('API readiness', health.ready, 'Cached dependency readiness'),
        renderHealthCard('Dependencies', health.deep, 'Postgres, Redis, NATS, and S3'),
        renderHealthCard('Converter host', health.converter, 'Static apps and local conversion server'),
      ].join('');

      const dependencies = health.deep.payload && Array.isArray(health.deep.payload.dependencies)
        ? health.deep.payload.dependencies
        : [];
      if (!dependencies.length) {
        el.healthDependencies.innerHTML = `
          <div class="maturity-health-message is-${escapeHtml(health.deep.tone)}">
            <strong>Dependency detail unavailable</strong>
            <span>${escapeHtml(state.healthError || health.deep.detail)}</span>
          </div>
        `;
        return;
      }

      const uptime = Number(health.deep.payload.uptime_seconds);
      el.healthDependencies.innerHTML = `
        <div class="maturity-dependency-header">
          <span>Dependency probe detail</span>
          <small>${Number.isFinite(uptime) ? `API uptime ${escapeHtml(formatDuration(uptime))}` : ''}</small>
        </div>
        ${dependencies.map((dependency) => {
          const tone = healthTone(dependency.status);
          const latency = Number.isFinite(Number(dependency.latency_ms))
            ? `${Number(dependency.latency_ms)} ms`
            : 'Not probed';
          return `
            <div class="maturity-dependency-row">
              <span class="maturity-health-dot is-${escapeHtml(tone)}" aria-hidden="true"></span>
              <strong>${escapeHtml(dependency.name)}</strong>
              <span>${escapeHtml(dependency.note || dependency.status)}</span>
              <small>${escapeHtml(latency)}</small>
            </div>
          `;
        }).join('')}
      `;
    }

    async function refreshHealth(options = {}) {
      if (state.healthPromise) return state.healthPromise;
      state.healthLoading = true;
      updateLiveState();
      state.healthPromise = (async () => {
        const results = await Promise.allSettled([
          fetchWithTimeout(`${apiBase}/healthz`),
          fetchWithTimeout(`${apiBase}/readyz`),
          fetchWithTimeout(`${apiBase}/healthz/deep`),
          fetchWithTimeout(`${converterBase}/health`),
        ]);
        const api = normalizeHealth(settledValue(results[0]), 'api');
        const ready = normalizeHealth(settledValue(results[1]), 'ready');
        const deep = normalizeHealth(settledValue(results[2]), 'deep');
        const converter = normalizeHealth(settledValue(results[3]), 'converter');
        state.health = {
          api,
          ready,
          deep,
          converter,
          checkedAt: new Date(),
        };
        const failed = [api, ready, deep, converter].filter((item) => item.tone === 'fail').length;
        state.healthError = failed ? `${failed} runtime check${failed === 1 ? '' : 's'} need attention.` : '';
        renderHealth();
        if (options.manual && !failed) {
          showInlineStatus('Evidence and runtime health refreshed.', 'success');
        }
        return state.health;
      })().catch((error) => {
        state.healthError = error.message || 'Runtime health refresh failed.';
        renderHealth();
        throw error;
      }).finally(() => {
        state.healthLoading = false;
        state.healthPromise = null;
        updateLiveState();
        const delay = state.report
          ? state.report.healthRefreshIntervalMs
          : DEFAULT_HEALTH_REFRESH_MS;
        scheduleHealthRefresh(delay);
      });
      return state.healthPromise;
    }

    function renderScoreCards() {
      if (!state.report) return;
      el.scoreCards.innerHTML = state.report.goals.map((goal) => {
        const score = clamp(goal.score, 0, 100);
        const selected = goal.id === state.selectedGoalId;
        const range = goal.expectedRange
          ? `${goal.expectedRange[0]}–${goal.expectedRange[1]}% published audit band`
          : 'No prior range';
        return `
          <button
            class="maturity-score-card${selected ? ' is-selected' : ''}"
            type="button"
            data-maturity-goal="${escapeHtml(goal.id)}"
            style="--maturity-score:${score}; --maturity-goal-color:${escapeHtml(goal.color || '#0b8b65')}"
            aria-pressed="${selected ? 'true' : 'false'}"
          >
            <div class="maturity-score-card-head">
              <span>${escapeHtml(goal.label)}</span>
              <small>${escapeHtml(range)}</small>
            </div>
            <div class="maturity-score-body">
              <div class="maturity-score-ring" aria-label="${escapeHtml(`${goal.label}: ${goal.roundedScore} percent audited maturity`)}">
                <span>
                  <strong>${escapeHtml(goal.roundedScore)}%</strong>
                  <small>maturity</small>
                </span>
              </div>
              <div class="maturity-score-copy">
                <p><b>Audited estimate.</b> ${escapeHtml(goal.description)}</p>
                <dl>
                  <div>
                    <dt>Audit confidence</dt>
                    <dd>${escapeHtml(goal.roundedConfidence)}%</dd>
                  </div>
                  <div>
                    <dt>Status-assigned weight</dt>
                    <dd>${escapeHtml(Math.round(goal.coverage))}%</dd>
                  </div>
                  <div>
                    <dt>Model gap</dt>
                    <dd>${escapeHtml(Math.round(goal.distance))} pts</dd>
                  </div>
                </dl>
              </div>
            </div>
          </button>
        `;
      }).join('');
    }

    function renderGoalTabs() {
      if (!state.report) return;
      el.goalTabs.innerHTML = state.report.goals.map((goal) => `
        <button
          type="button"
          class="${goal.id === state.selectedGoalId ? 'is-active' : ''}"
          data-maturity-goal="${escapeHtml(goal.id)}"
        >
          <span>${escapeHtml(goal.shortLabel || goal.label)}</span>
          <strong>${escapeHtml(goal.roundedScore)}%</strong>
        </button>
      `).join('');
    }

    function capabilitySearchText(capability) {
      const evidence = Array.isArray(capability.evidence)
        ? capability.evidence.map((entry) => `${entry.label || ''} ${entry.path || ''}`).join(' ')
        : '';
      const blockers = capability.blockers
        .map((blocker) => `${blocker.title || ''} ${blocker.detail || ''} ${blocker.gate || ''}`)
        .join(' ');
      return [
        capability.name,
        capability.summary,
        capability.nextMilestone,
        evidence,
        blockers,
      ].join(' ').toLowerCase();
    }

    function renderCapability(capability, goal) {
      const weight = Number(capability.weights[goal.id]) || 0;
      const normalizedWeight = goal.totalWeight ? (weight / goal.totalWeight) * 100 : 0;
      const contribution = (capability.statusMeta.score * normalizedWeight) / 100;
      const evidence = Array.isArray(capability.evidence) ? capability.evidence : [];
      const reviewRequired = !!state.evidence?.reviewCapabilityIds?.includes(capability.id);
      return `
        <article class="maturity-capability-card${reviewRequired ? ' is-review-required' : ''}">
          <div class="maturity-capability-main">
            <div class="maturity-capability-heading">
              <div>
                <span class="maturity-status-badge is-${escapeHtml(statusTone(capability.statusMeta.id))}">
                  ${escapeHtml(capability.statusMeta.label)}
                </span>
                <span class="maturity-confidence-label">${escapeHtml(capability.confidenceMeta.label)}</span>
                ${reviewRequired ? '<span class="maturity-review-label">Review required</span>' : ''}
              </div>
              <h3>${escapeHtml(capability.name)}</h3>
              <p>${escapeHtml(capability.summary || '')}</p>
            </div>
            <div class="maturity-capability-metrics">
              <div>
                <span>Audit points</span>
                <strong>${escapeHtml(capability.statusMeta.score)}</strong>
              </div>
              <div>
                <span>Model weight</span>
                <strong>${escapeHtml(Math.round(normalizedWeight))}%</strong>
              </div>
              <div>
                <span>Audit contribution</span>
                <strong>${escapeHtml(contribution.toFixed(1))}</strong>
              </div>
            </div>
          </div>
          <div class="maturity-capability-progress" aria-hidden="true">
            <span style="width:${clamp(capability.statusMeta.score, 0, 100)}%"></span>
          </div>
          <details class="maturity-capability-details">
            <summary>Evidence and next proof</summary>
            <div class="maturity-capability-detail-grid">
              <div>
                <span>Next milestone</span>
                <p>${escapeHtml(capability.nextMilestone || 'No milestone recorded.')}</p>
              </div>
              <div>
                <span>Active evidence</span>
                ${evidence.length
                  ? `<ul>${evidence.map((entry) => `
                    <li>
                      <strong>${escapeHtml(entry.label || 'Source')}</strong>
                      <code>${escapeHtml(entry.path || '')}</code>
                    </li>
                  `).join('')}</ul>`
                  : '<p>No evidence anchors recorded.</p>'}
              </div>
            </div>
          </details>
        </article>
      `;
    }

    function renderCapabilities() {
      const goal = selectedGoal();
      if (!state.report || !goal) return;
      const query = state.query.trim().toLowerCase();
      const weightedCapabilities = state.report.capabilities
        .filter((capability) => Number(capability.weights[goal.id]) > 0);
      const capabilities = weightedCapabilities
        .filter((capability) => state.status === 'all' || capability.statusMeta.id === state.status)
        .filter((capability) => !query || capabilitySearchText(capability).includes(query))
        .sort((left, right) => (
          Number(right.weights[goal.id]) - Number(left.weights[goal.id])
          || right.statusMeta.score - left.statusMeta.score
          || left.name.localeCompare(right.name)
        ));
      const visibleCount = Math.min(state.visibleCapabilityCount, capabilities.length);
      const visibleCapabilities = capabilities.slice(0, visibleCount);

      el.capabilityTitle.textContent = `Audited ${goal.label} model`;
      el.capabilityDescription.textContent = `${goal.description} This breakdown prioritizes work; it is not the proof-gated exact parity score. Showing ${visibleCount} of ${capabilities.length} matching weighted capabilities.`;
      const activeFilters = [
        state.query.trim() ? { key: 'query', label: 'Search', value: `“${state.query.trim()}”` } : null,
        state.status !== 'all' ? { key: 'status', label: 'Status', value: `${state.status.charAt(0).toUpperCase()}${state.status.slice(1)}` } : null,
      ].filter(Boolean);
      el.capabilitySearchClear.hidden = !state.query.trim();
      el.capabilityFiltersReset.disabled = activeFilters.length === 0;
      el.capabilityFilterStatus.dataset.activeFilterCount = String(activeFilters.length);
      el.capabilityFilterStatus.innerHTML = `
        <div class="admin-directory-result-summary">
          <span aria-hidden="true">${icon('target')}</span>
          <div>
            <strong>${escapeHtml(`${capabilities.length} matching capabilities`)}</strong>
            <small>${escapeHtml(`${visibleCount} visible · ${weightedCapabilities.length} weighted for this goal`)}</small>
          </div>
        </div>
        <div class="admin-directory-filter-chips" aria-label="Active capability filters">
          ${activeFilters.length ? activeFilters.map((filter) => `
            <button type="button" data-maturity-filter-clear="${escapeHtml(filter.key)}" title="Remove ${escapeHtml(filter.label)} filter">
              <span>${escapeHtml(filter.label)}</span><strong>${escapeHtml(filter.value)}</strong>${icon('close')}
            </button>
          `).join('') : `<span class="admin-directory-filter-clear-state">${icon('check')} All weighted capabilities</span>`}
        </div>
      `;
      if (!capabilities.length) {
        el.capabilityList.innerHTML = `
          <div class="maturity-capability-empty admin-directory-empty-state">
            <span aria-hidden="true">${icon('search')}</span>
            <div><strong>No matching capabilities</strong><p>Remove the query or status filter to broaden this scorecard.</p></div>
            <button class="admin-button admin-button--secondary" type="button" data-maturity-action="reset-capability-filters">Clear filters</button>
          </div>
        `;
        return;
      }
      el.capabilityList.innerHTML = visibleCapabilities
        .map((capability) => renderCapability(capability, goal))
        .join('') + (capabilities.length > CAPABILITY_PAGE_SIZE ? `
          <div class="maturity-capability-pagination">
            <span>${escapeHtml(`Showing ${visibleCount} of ${capabilities.length}`)}</span>
            <div>
              ${visibleCount < capabilities.length
                ? `<button class="admin-button admin-button--secondary" type="button" data-maturity-action="show-more-capabilities">
                    Show ${escapeHtml(Math.min(CAPABILITY_PAGE_SIZE, capabilities.length - visibleCount))} more
                  </button>`
                : ''}
              ${visibleCount > CAPABILITY_PAGE_SIZE
                ? '<button class="admin-button admin-button--ghost" type="button" data-maturity-action="show-fewer-capabilities">Show fewer</button>'
                : ''}
            </div>
          </div>
        ` : '');
    }

    function renderBlockers() {
      const goal = selectedGoal();
      if (!state.report || !goal) return;
      const blockers = model.blockersForGoal(state.report, goal.id, 7);
      if (!blockers.length) {
        el.blockerList.innerHTML = '<div class="admin-empty">No blockers recorded for this goal.</div>';
        return;
      }
      el.blockerList.innerHTML = blockers.map((blocker, index) => `
        <article class="maturity-blocker">
          <div class="maturity-blocker-rank">${index + 1}</div>
          <div>
            <div class="maturity-blocker-meta">
              <span class="maturity-severity is-${escapeHtml(blocker.severity)}">${escapeHtml(blocker.severity)}</span>
              <span>${escapeHtml(blocker.gate || 'Ungated')}</span>
              <span>${escapeHtml(blocker.capabilityName)}</span>
            </div>
            <h3>${escapeHtml(blocker.title)}</h3>
            <p>${escapeHtml(blocker.detail || '')}</p>
          </div>
          <div class="maturity-blocker-impact">
            <span>Impact</span>
            <strong>${escapeHtml(Math.round(blocker.impact))}</strong>
          </div>
        </article>
      `).join('');
    }

    function renderValidation() {
      if (!state.report) return;
      const validation = state.report.validation;
      el.validationSummary.textContent = `${validation.counts.passing}/${validation.total} passing`;
      if (!validation.checks.length) {
        el.validationList.innerHTML = '<div class="admin-empty">No recorded validation checks.</div>';
        return;
      }
      el.validationList.innerHTML = validation.checks.map((check) => {
        const status = VALIDATION_LABELS[check.status] ? check.status : 'unknown';
        const verified = check.verifiedAtTime
          ? `Auto · ${formatTime(check.verifiedAtTime)}`
          : check.verifiedAt
            ? `Snapshot · ${formatDateOnly(check.verifiedAt)}`
            : 'Not verified';
        const duration = Number.isFinite(Number(check.durationMs))
          ? ` · ${Number(check.durationMs) < 1000
            ? `${Math.round(Number(check.durationMs))} ms`
            : formatDuration(Number(check.durationMs) / 1000)}`
          : '';
        return `
          <article class="maturity-validation-row">
            <span class="maturity-validation-state is-${escapeHtml(status)}" aria-hidden="true"></span>
            <div>
              <div class="maturity-validation-head">
                <strong>${escapeHtml(check.label || check.id)}</strong>
                <span>${escapeHtml(VALIDATION_LABELS[status])}</span>
              </div>
              <p>${escapeHtml(check.detail || '')}</p>
              <code>${escapeHtml(check.command || 'No command recorded')}</code>
              <small class="maturity-validation-meta">${escapeHtml(`${verified}${duration}`)}</small>
            </div>
          </article>
        `;
      }).join('');
    }

    function renderMethodology() {
      if (!state.report) return;
      const measurement = state.measurement;
      const inventory = measurement?.inventory || {};
      const proof = measurement?.proof || {};
      const rules = Array.isArray(state.report.methodology.rules)
        ? state.report.methodology.rules
        : [];
      const statusEntries = Object.entries(state.report.statusScale);
      const goalTotals = state.report.goals.map((goal) => `
        <span><strong>${escapeHtml(goal.totalWeight)}</strong> ${escapeHtml(goal.shortLabel || goal.label)} weight</span>
      `).join('');
      el.methodology.innerHTML = `
        <div class="maturity-methodology-formulas">
          <div class="maturity-formula-card is-proof-gated">
            <span>Measured Figma parity</span>
            <strong>Σ(verified atomic rows × domain weight) ÷ total weighted target rows</strong>
            <p>Only fresh verified rows count. Partial, unknown, blocked, unsupported, stale, and uncatalogued scope all contribute zero. The score is withheld until every required measurement dimension is present.</p>
            <div class="maturity-weight-totals">
              <span><strong>${escapeHtml(inventory.measurementReadyCoveragePercent || 0)}%</strong> full-spectrum readiness</span>
              <span><strong>${escapeHtml(inventory.ledgerCoveragePercent || 0)}%</strong> atomic ledger coverage</span>
              <span><strong>${escapeHtml(proof.verifiedRows || 0)}/${escapeHtml(proof.totalRows || 0)}</strong> recorded verified rows</span>
            </div>
          </div>
          <div class="maturity-formula-card is-audit-model">
            <span>Audited implementation maturity</span>
            <strong>Σ(status points × goal weight) ÷ Σ(goal weight)</strong>
            <p>${escapeHtml(state.report.methodology.summary || '')} This dated planning model never substitutes for the proof-gated parity score.</p>
            <div class="maturity-weight-totals">${goalTotals}</div>
          </div>
        </div>
        <div class="maturity-status-scale">
          ${statusEntries.map(([id, entry]) => `
            <div>
              <span class="maturity-status-badge is-${escapeHtml(statusTone(id))}">${escapeHtml(entry.label)}</span>
              <strong>${escapeHtml(entry.score)} points</strong>
              <p>${escapeHtml(entry.description || '')}</p>
            </div>
          `).join('')}
        </div>
        <div class="maturity-methodology-notes">
          <div>
            <span>Audit rules</span>
            ${rules.length
              ? `<ul>${rules.map((rule) => `<li>${escapeHtml(rule)}</li>`).join('')}</ul>`
              : '<p>No audit rules recorded.</p>'}
          </div>
          <div>
            <span>Source documents</span>
            <ul>
              ${state.report.sources.map((source) => `
                <li>
                  ${escapeHtml(source.label || 'Source')}
                  <code>${escapeHtml(source.path || '')}</code>
                </li>
              `).join('')}
              <li>
                Proof-gated parity denominator
                <code>docs/parity/coverage-registry.json</code>
              </li>
              <li>
                Prototype atomic ledger
                <code>docs/parity/prototype-coverage/v1.0.0/matrix.tsv</code>
              </li>
            </ul>
          </div>
        </div>
      `;
    }

    function renderReport() {
      if (!state.report) return;
      const goalExists = state.report.goals.some((goal) => goal.id === state.selectedGoalId);
      if (!goalExists) {
        state.selectedGoalId = state.report.goals.some((goal) => goal.id === 'figma')
          ? 'figma'
          : state.report.goals[0].id;
      }
      el.verifiedDate.textContent = formatDateOnly(state.report.lastVerified);
      const automation = state.evidence?.available
        ? state.evidence.watching ? 'watched evidence' : 'periodic evidence'
        : 'snapshot evidence';
      el.freshness.textContent = `${freshnessLabel(state.report.freshness.days)} · ${state.report.capabilities.length} capability pillars · ${automation}`;
      el.freshness.classList.toggle('is-stale', state.report.freshness.isStale);
      renderMeasurement();
      renderScoreCards();
      renderGoalTabs();
      renderCapabilities();
      renderBlockers();
      renderValidation();
      renderMethodology();
      renderEvidenceState();
      updateLiveState();
    }

    async function refreshCatalog(options = {}) {
      if (state.catalogPromise) return state.catalogPromise;
      state.catalogLoading = true;
      state.catalogError = '';
      updateLiveState();
      state.catalogPromise = (async () => {
        const separator = CATALOG_URL.includes('?') ? '&' : '?';
        const response = await fetch(`${CATALOG_URL}${separator}ts=${Date.now()}`, {
          cache: 'no-store',
          headers: catalogHeaders,
        });
        if (!response.ok) {
          throw new Error(`Capability catalog request failed (${response.status}).`);
        }
        const catalog = await response.json();
        state.catalog = catalog;
        recalculateReport();
        state.catalogLoadedAt = new Date();
        renderReport();
        if (options.manual) {
          showInlineStatus('Evidence catalog recalculated from the latest checked-in data.', 'success');
        } else if (state.report.freshness.isStale) {
          showInlineStatus(`This assessment is ${state.report.freshness.days} days old. Re-audit before making release claims.`, 'warning');
        } else {
          showInlineStatus('');
        }
        return state.report;
      })().catch((error) => {
        state.catalogError = error.message || 'Capability catalog refresh failed.';
        showInlineStatus(state.catalogError, 'error');
        if (!state.report) {
          el.scoreCards.innerHTML = `
            <article class="maturity-loading-card is-error">
              <strong>Could not calculate product maturity</strong>
              <span>${escapeHtml(state.catalogError)}</span>
            </article>
          `;
        }
        throw error;
      }).finally(() => {
        state.catalogLoading = false;
        state.catalogPromise = null;
        updateLiveState();
        const delay = state.report ? state.report.refreshIntervalMs : DEFAULT_CATALOG_REFRESH_MS;
        scheduleCatalogRefresh(delay);
      });
      return state.catalogPromise;
    }

    function updateLiveState() {
      const now = Date.now();
      const catalogAgeSeconds = state.catalogLoadedAt
        ? Math.max(0, Math.floor((now - state.catalogLoadedAt.getTime()) / 1000))
        : null;
      const remainingSeconds = state.nextCatalogRefreshAt
        ? Math.max(0, Math.ceil((state.nextCatalogRefreshAt - now) / 1000))
        : null;
      let label = 'Connecting';
      let tone = 'loading';

      if (state.catalogLoading) {
        label = 'Recalculating';
      } else if (state.catalogError && !state.report) {
        label = 'Catalog unavailable';
        tone = 'error';
      } else if (state.catalogError) {
        label = 'Using last good catalog';
        tone = 'warning';
      } else if (state.report) {
        if (state.evidence?.running) {
          label = `Validating · ${state.evidence.activeCheckIds.length || 'all'} checks`;
          tone = 'warning';
        } else if (state.evidence?.reviewRequired) {
          label = `Review required · ${state.evidence.reviewCapabilityIds.length} capabilities`;
          tone = 'warning';
        } else if (state.measurement?.validation?.state === 'stale') {
          label = `Validation stale · ${state.measurement.validation.freshCheckCount || 0}/${state.measurement.validation.total || 0} fresh`;
          tone = 'warning';
        } else if (['failing', 'warning'].includes(state.measurement?.validation?.state)) {
          label = `Validation ${state.measurement.validation.state}`;
          tone = 'warning';
        } else if (state.evidence?.available) {
          label = state.evidence.watching ? 'Watching · validation current' : 'Automatic · validation current';
          tone = state.report.freshness.isStale ? 'warning' : 'live';
        } else {
          label = catalogAgeSeconds === 0 ? 'Live · just recalculated' : `Live · ${catalogAgeSeconds}s ago`;
          tone = state.report.freshness.isStale ? 'warning' : 'live';
        }
      }

      el.liveBadge.className = `maturity-live-badge is-${tone}`;
      el.liveBadge.innerHTML = `<i aria-hidden="true"></i>${escapeHtml(label)}`;
      el.refreshCountdown.textContent = remainingSeconds == null
        ? 'Waiting…'
        : `${remainingSeconds}s`;

      if (el.sidebarLiveState) {
        const runtimeProblem = state.health && [
          state.health.api,
          state.health.ready,
          state.health.deep,
          state.health.converter,
        ].some((item) => item.tone === 'fail');
        const exactParityUnavailable = state.measurement && !state.measurement.exactParity?.available;
        const evidenceNeedsAttention = state.evidence?.reviewRequired
          || state.evidenceError
          || exactParityUnavailable;
        const sidebarTone = state.catalogError
          ? 'error'
          : runtimeProblem || evidenceNeedsAttention
            ? 'warning'
            : state.report
              ? 'live'
              : 'loading';
        const sidebarLabel = state.catalogError
          ? 'Evidence refresh needs attention'
          : runtimeProblem
            ? 'Runtime health needs attention'
            : state.evidence?.reviewRequired
              ? `${state.evidence.reviewCapabilityIds.length} capability reviews pending`
              : state.evidenceError
                ? 'Automatic evidence needs attention'
                : exactParityUnavailable
                  ? `${state.measurement.inventory?.measurementReadyCoveragePercent || 0}% parity evidence-ready · exact unscored`
                  : state.measurement?.exactParity?.available
                    ? `${state.measurement.exactParity.value}% measured Figma parity`
                    : state.report
                      ? `${selectedGoal() ? selectedGoal().roundedScore : '—'}% audited ${selectedGoal()?.shortLabel || selectedGoal()?.label || 'maturity'}`
                      : 'Waiting for evidence';
        el.sidebarLiveState.className = `admin-sidebar-live is-${sidebarTone}`;
        el.sidebarLiveState.innerHTML = `<i aria-hidden="true"></i>${escapeHtml(sidebarLabel)}`;
      }
    }

    function selectGoal(goalId) {
      if (!state.report || !state.report.goals.some((goal) => goal.id === goalId)) return;
      state.selectedGoalId = goalId;
      state.visibleCapabilityCount = CAPABILITY_PAGE_SIZE;
      renderScoreCards();
      renderGoalTabs();
      renderCapabilities();
      renderBlockers();
      updateLiveState();
    }

    function bindEvents() {
      const selectFromEvent = (event) => {
        const target = event.target.closest('[data-maturity-goal]');
        if (target) selectGoal(target.dataset.maturityGoal);
      };
      el.scoreCards.addEventListener('click', selectFromEvent);
      el.goalTabs.addEventListener('click', selectFromEvent);
      el.refreshEvidenceButton?.addEventListener('click', async () => {
        el.refreshEvidenceButton.disabled = true;
        try {
          await refreshEvidence({ manual: true });
        } catch (error) {
          showInlineStatus(error.message || 'Could not start fresh validation.', 'error');
        } finally {
          renderMeasurement();
        }
      });
      el.capabilitySearch.addEventListener('input', () => {
        state.query = el.capabilitySearch.value;
        state.visibleCapabilityCount = CAPABILITY_PAGE_SIZE;
        renderCapabilities();
      });
      el.statusFilter.addEventListener('change', () => {
        state.status = el.statusFilter.value;
        state.visibleCapabilityCount = CAPABILITY_PAGE_SIZE;
        renderCapabilities();
      });
      el.capabilityToolbar.addEventListener('click', (event) => {
        const control = event.target.closest('[data-maturity-filter-clear]');
        if (!control) return;
        const key = control.dataset.maturityFilterClear;
        if (key === 'query' || key === 'all') {
          state.query = '';
          el.capabilitySearch.value = '';
        }
        if (key === 'status' || key === 'all') {
          state.status = 'all';
          el.statusFilter.value = 'all';
        }
        state.visibleCapabilityCount = CAPABILITY_PAGE_SIZE;
        renderCapabilities();
        if (key === 'query') el.capabilitySearch.focus({ preventScroll: true });
      });
      el.capabilityList.addEventListener('click', (event) => {
        const action = event.target.closest('[data-maturity-action]');
        if (!action) return;
        if (action.dataset.maturityAction === 'show-more-capabilities') {
          state.visibleCapabilityCount += CAPABILITY_PAGE_SIZE;
          renderCapabilities();
        } else if (action.dataset.maturityAction === 'show-fewer-capabilities') {
          state.visibleCapabilityCount = CAPABILITY_PAGE_SIZE;
          renderCapabilities();
          el.capabilityList.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (action.dataset.maturityAction === 'reset-capability-filters') {
          state.query = '';
          state.status = 'all';
          state.visibleCapabilityCount = CAPABILITY_PAGE_SIZE;
          el.capabilitySearch.value = '';
          el.statusFilter.value = 'all';
          renderCapabilities();
          el.capabilitySearch.focus({ preventScroll: true });
        }
      });
    }

    async function refreshAll(options = {}) {
      const results = await Promise.allSettled([
        refreshCatalog(options),
        refreshHealth(options),
        refreshEvidence(options),
      ]);
      return {
        catalog: results[0],
        health: results[1],
        evidence: results[2],
        ok: results.every((result) => result.status === 'fulfilled'),
      };
    }

    function start() {
      if (state.started) return;
      state.started = true;
      state.stopped = false;
      bindEvents();
      state.clockTimer = window.setInterval(updateLiveState, 1000);
      refreshAll().catch(() => {});
    }

    function stop() {
      state.stopped = true;
      window.clearTimeout(state.catalogTimer);
      window.clearTimeout(state.healthTimer);
      window.clearTimeout(state.evidenceTimer);
      window.clearTimeout(state.statusTimer);
      window.clearInterval(state.clockTimer);
    }

    return Object.freeze({
      refreshAll,
      selectGoal,
      start,
      stop,
    });
  }

  window.ProductMaturityDashboard = Object.freeze({
    create: createDashboard,
  });
})();
