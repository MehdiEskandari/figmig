(function (root, factory) {
  root.ParityCoverageDashboard = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_API_PATH = '/api/admin/parity-corpus';
  const MAX_CLIENT_FILE_BYTES = 750 * 1024 * 1024;
  const MAX_SELECTION_FILES = 200;

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function escapeAttribute(value) {
    return escapeHtml(value);
  }

  function icon(name) {
    return globalThis.AdminIcons && typeof globalThis.AdminIcons.svg === 'function'
      ? globalThis.AdminIcons.svg(name)
      : '';
  }

  function formatNumber(value) {
    return new Intl.NumberFormat().format(Number(value) || 0);
  }

  function formatCoverage(value) {
    return value == null ? '—' : `${Math.round(value)}%`;
  }

  function formatBytes(value) {
    const bytes = Number(value) || 0;
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const amount = bytes / (1024 ** index);
    return `${amount >= 10 || index === 0 ? Math.round(amount) : amount.toFixed(1)} ${units[index]}`;
  }

  function formatDate(value) {
    if (!value) return 'No evidence yet';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  }

  function formatRelativeDate(value) {
    if (!value) return 'Awaiting import';
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return value;
    const days = Math.round((time - Date.now()) / 86400000);
    const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    if (Math.abs(days) <= 31) return formatter.format(days, 'day');
    return formatDate(value);
  }

  function option(value, label, selected) {
    return `<option value="${escapeAttribute(value)}"${selected === value ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  }

  function create(options = {}) {
    const container = document.getElementById(options.containerId || 'parityCoverageConsole');
    if (!container) throw new Error('Parity / Coverage container was not found.');
    const model = globalThis.ParityCoverageModel;
    if (!model) throw new Error('Parity coverage model failed to load.');
    const apiBase = String(options.apiBase || globalThis.location?.origin || '').replace(/\/+$/, '');
    const apiPath = String(options.apiPath || DEFAULT_API_PATH);

    const state = {
      dataset: null,
      loading: false,
      uploading: false,
      uploadProgress: null,
      uploadNotice: null,
      downloading: new Set(),
      error: '',
      filters: {
        query: '',
        attention: 'all',
        support: 'all',
        visual: 'all',
        processing: 'all',
        sort: 'attention',
      },
      page: 1,
      pageSize: Number(options.pageSize) || 25,
      expanded: new Set(),
      started: false,
      pollTimer: null,
    };

    function activeFilterCount() {
      return Number(Boolean(state.filters.query))
        + ['attention', 'support', 'visual', 'processing'].filter((key) => state.filters[key] !== 'all').length;
    }

    function dataModeLabel() {
      if (!state.dataset) return 'Corpus unavailable';
      if (state.dataset.displayMode === 'empty') return 'Corpus ready';
      return 'Local corpus connected';
    }

    function dataModeTone() {
      if (!state.dataset || state.dataset.displayMode === 'empty') return 'empty';
      return 'imported';
    }

    function renderModeNotice() {
      if (!state.dataset) return '';
      if (!state.dataset.files.length) return '';
      return `
        <section class="coverage-data-notice is-imported" role="note">
          <span>${icon('check')}</span>
          <div>
            <strong>Real manifest inventories loaded</strong>
            <p>${escapeHtml(state.dataset.corpus.source)} · refreshed ${escapeHtml(formatDate(state.dataset.generatedAt))}. No Figma or browser parity capture runs from this page.</p>
          </div>
        </section>
      `;
    }

    function renderSummaryCard(label, value, detail, tone, symbol) {
      return `
        <article class="coverage-summary-card is-${escapeAttribute(tone)}">
          <span class="coverage-summary-icon">${icon(symbol)}</span>
          <div>
            <span>${escapeHtml(label)}</span>
            <strong>${escapeHtml(value)}</strong>
            <small>${escapeHtml(detail)}</small>
          </div>
        </article>
      `;
    }

    function renderImportPanel() {
      const progress = state.uploadProgress;
      const notice = state.uploadNotice;
      return `
        <section class="admin-panel coverage-import-panel${state.uploading ? ' is-uploading' : ''}" data-coverage-dropzone>
          <div class="coverage-import-mark">${icon('folder')}</div>
          <div class="coverage-import-copy">
            <p class="admin-eyebrow">Managed corpus ingestion</p>
            <h2>Add Figma files for manifest analysis</h2>
            <p>Select up to ${MAX_SELECTION_FILES} <code>.fig</code> files. Each file is stored locally, deduplicated by content, decoded by the existing converter, and classified by the checked-in feature inventory. Visual capture is not started.</p>
            ${notice ? `<div class="coverage-import-notice is-${escapeAttribute(notice.tone || 'info')}" role="status">${escapeHtml(notice.message)}</div>` : ''}
          </div>
          <div class="coverage-import-actions">
            <input id="parityCorpusFiles" type="file" accept=".fig,application/octet-stream" multiple hidden${state.uploading ? ' disabled' : ''} />
            <button class="admin-button admin-button--primary" type="button" data-coverage-action="choose-files"${state.uploading ? ' disabled' : ''}>
              ${icon('plus')}<span>${state.uploading ? 'Importing…' : 'Add .fig files'}</span>
            </button>
            <small>${progress ? `${formatNumber(progress.completed)}/${formatNumber(progress.total)} files · ${escapeHtml(progress.current || '')}` : 'Drag and drop also works · 750 MiB max per file'}</small>
            ${progress ? `<span class="coverage-import-progress" aria-hidden="true"><i style="width:${Math.round((progress.completed / Math.max(1, progress.total)) * 100)}%"></i></span>` : ''}
          </div>
        </section>
      `;
    }

    function renderHeader(summary) {
      const processing = summary.processingCounts;
      const pending = processing.queued + processing.processing;
      return `
        <section class="coverage-hero">
          <div class="coverage-hero-copy">
            <div class="coverage-hero-meta">
              <span class="coverage-mode-badge is-${dataModeTone()}"><i aria-hidden="true"></i>${escapeHtml(dataModeLabel())}</span>
              <span>${escapeHtml(state.dataset.corpus.name)}</span>
            </div>
            <p class="admin-eyebrow">Corpus parity intelligence</p>
            <h2>Separate support gaps from visual regressions.</h2>
            <p>Build a durable local corpus from real <code>.fig</code> files, read manifest-based support coverage, and keep visual-fidelity evidence as a separate signal for a future capture pipeline.</p>
          </div>
          <div class="coverage-hero-key" aria-label="Assessment key">
            <article>
              <span class="coverage-key-mark is-regression">${icon('alert-circle')}</span>
              <div><strong>Claimed regression</strong><small>A feature we count as supported now differs visually.</small></div>
            </article>
            <article>
              <span class="coverage-key-mark is-gap">${icon('warning')}</span>
              <div><strong>Capability gap</strong><small>The file uses an unsupported decoded feature.</small></div>
            </article>
            <article>
              <span class="coverage-key-mark is-unknown">${icon('eye-off')}</span>
              <div><strong>Evidence missing</strong><small>No comparable frame evidence has been imported.</small></div>
            </article>
          </div>
        </section>

        ${renderModeNotice()}
        ${renderImportPanel()}

        <section class="coverage-summary-grid" aria-label="Corpus parity summary">
          ${renderSummaryCard(
            'Corpus files',
            formatNumber(summary.files),
            `${formatNumber(summary.pages)} pages · ${formatNumber(summary.frames)} frames`,
            'neutral',
            'document',
          )}
          ${renderSummaryCard(
            'Analysis state',
            `${formatNumber(processing.ready)}/${formatNumber(summary.files)} ready`,
            `${formatNumber(pending)} pending · ${formatNumber(processing.failed)} failed`,
            processing.failed ? 'regression' : 'coverage',
            processing.failed ? 'alert-circle' : 'check',
          )}
          ${renderSummaryCard(
            'Average coverage',
            formatCoverage(summary.averageCoverage),
            `${formatNumber(summary.featureTotals.supported)} supported · ${formatNumber(summary.featureTotals.partial)} partial`,
            'coverage',
            'chart',
          )}
          ${renderSummaryCard(
            'Capability gaps',
            formatNumber(summary.capabilityGapFiles),
            `${formatNumber(summary.featureTotals.unsupported)} unsupported feature uses`,
            'gap',
            'warning',
          )}
          ${renderSummaryCard(
            'Visual evidence',
            `${formatNumber(summary.visualEvidenceFiles)}/${formatNumber(summary.files)}`,
            `${formatNumber(summary.claimedRegressions)} claimed regressions · ${Math.round(summary.visualEvidencePercent)}% compared`,
            'evidence',
            'eye',
          )}
        </section>
      `;
    }

    function attentionBadge(file) {
      if (file.attentionType === 'both') {
        return '<span class="coverage-attention is-regression">Regression + gap</span>';
      }
      if (file.attentionType === 'regression') {
        return '<span class="coverage-attention is-regression">Claimed regression</span>';
      }
      if (file.attentionType === 'capability_gap') {
        return '<span class="coverage-attention is-gap">Capability gap</span>';
      }
      if (file.attentionType === 'waiting') {
        return '<span class="coverage-attention is-waiting">Evidence missing</span>';
      }
      return '<span class="coverage-attention is-clean">No flagged issue</span>';
    }

    function renderCoverageMeter(file) {
      const value = file.features.coveragePercent;
      const width = value == null ? 0 : Math.max(0, Math.min(100, value));
      return `
        <div class="coverage-meter-cell">
          <div>
            <strong>${escapeHtml(formatCoverage(value))}</strong>
            <span>${escapeHtml(file.supportStatus)}</span>
          </div>
          <div class="coverage-meter${value == null ? ' is-unknown' : ''}" aria-label="${escapeAttribute(value == null ? 'Coverage unknown' : `${value}% weighted feature coverage`)}">
            <span style="width:${width}%"></span>
          </div>
        </div>
      `;
    }

    function renderFeatureCounts(file) {
      return `
        <div class="coverage-feature-counts" aria-label="Feature support counts">
          <span class="is-supported" title="Supported"><b>${formatNumber(file.features.supported)}</b>S</span>
          <span class="is-partial" title="Partial"><b>${formatNumber(file.features.partial)}</b>P</span>
          <span class="is-unsupported" title="Unsupported"><b>${formatNumber(file.features.unsupported)}</b>U</span>
          <span class="is-unknown" title="Unknown"><b>${formatNumber(file.features.unknown)}</b>?</span>
        </div>
      `;
    }

    function visualStatus(file) {
      const status = file.visual.status;
      const labels = {
        pass: 'Parity pass',
        watch: 'Review',
        regression: 'Regression',
        unverified: 'No evidence',
      };
      const severity = file.visual.diffSeverity;
      const diff = file.visual.diffPercent == null ? '' : `${file.visual.diffPercent}% diff`;
      const detail = severity === 'unknown'
        ? diff || 'Severity unknown'
        : severity === 'none'
          ? diff || 'No material diff'
          : [severity, diff].filter(Boolean).join(' · ');
      return `
        <div class="coverage-visual-state is-${escapeAttribute(status)}">
          <span><i aria-hidden="true"></i>${escapeHtml(labels[status])}</span>
          <small>${escapeHtml(detail)}</small>
        </div>
      `;
    }

    function evidenceState(file) {
      const compared = file.visual.comparedFrames
        ? `${formatNumber(file.visual.comparedFrames)}/${formatNumber(file.frames)} frames`
        : 'No compared frames';
      const statusLabels = {
        queued: 'Queued',
        processing: 'Processing',
        ready: 'Ready',
        failed: 'Failed',
      };
      return `
        <div class="coverage-evidence-state">
          <em class="coverage-processing-state is-${escapeAttribute(file.processing.status)}"><i aria-hidden="true"></i>${escapeHtml(statusLabels[file.processing.status])}</em>
          <strong>${escapeHtml(file.evidence.label || file.evidence.state.replaceAll('_', ' '))}</strong>
          <span>${escapeHtml(formatRelativeDate(file.evidence.updatedAt))}</span>
          <small>${escapeHtml(file.processing.status === 'ready' ? compared : file.processing.error || 'Manifest analysis pending')}</small>
        </div>
      `;
    }

    function renderNameList(title, names, emptyLabel) {
      const list = names.length
        ? `<ul>${names.slice(0, 5).map((name) => `<li>${escapeHtml(name)}</li>`).join('')}</ul>`
        : `<p>${escapeHtml(emptyLabel)}</p>`;
      return `<div><strong>${escapeHtml(title)}</strong>${list}</div>`;
    }

    function renderArtifacts(file) {
      if (!file.evidence.artifacts.length) {
        return '<p class="coverage-detail-muted">No artifact references are attached to this record.</p>';
      }
      return `
        <ul class="coverage-artifact-list">
          ${file.evidence.artifacts.map((artifact) => `
            <li>
              <span>${icon(artifact.kind === 'screenshot' ? 'eye' : 'document')}</span>
              <div><strong>${escapeHtml(artifact.label)}</strong><code>${escapeHtml(artifact.path)}</code></div>
            </li>
          `).join('')}
        </ul>
      `;
    }

    function renderConversionCompatibility(file) {
      const compatibility = file.conversionCompatibility;
      const labels = {
        current: 'Current contract',
        unversioned: 'Version unknown',
        reconversion_recommended: 'New-job reconversion recommended',
        blocked: 'Source or manifest required',
        pending: 'Check pending',
      };
      const provenance = compatibility.producerStatus === 'versioned'
        ? `Contract v${compatibility.conversionContractVersion}`
        : 'Converter/parser provenance unavailable';
      return `
        <div class="coverage-compatibility-state is-${escapeAttribute(compatibility.status)}">
          <strong>${escapeHtml(labels[compatibility.status])}</strong>
          <p>${escapeHtml(compatibility.summary)}</p>
          <small>${escapeHtml(provenance)} · Read-only report</small>
        </div>
      `;
    }

    function renderDetailRow(file) {
      return `
        <tr class="coverage-detail-row">
          <td colspan="7">
            <div class="coverage-detail-grid">
              <section>
                <header><span>${icon('chart')}</span><div><strong>Feature inventory</strong><small>${formatNumber(file.features.total)} classified feature uses</small></div></header>
                <div class="coverage-detail-lists">
                  ${renderNameList('Unsupported', file.features.unsupportedNames, 'No named unsupported features.')}
                  ${renderNameList('Partial', file.features.partialNames, 'No named partial features.')}
                </div>
              </section>
              <section>
                <header><span>${icon(file.claimedRegression ? 'alert-circle' : 'eye')}</span><div><strong>Visual fidelity</strong><small>${escapeHtml(file.visual.diffSeverity)} severity</small></div></header>
                <p>${escapeHtml(file.visual.summary || 'No frame-level visual summary has been imported.')}</p>
                ${file.sourceUrl ? `<a href="${escapeAttribute(file.sourceUrl)}" target="_blank" rel="noopener">Open converted file ${icon('external-link')}</a>` : ''}
                ${file.processing.status === 'failed' ? `
                  <div class="coverage-failure-detail">
                    <strong>Analysis failed</strong>
                    <p>${escapeHtml(file.processing.error || 'The converter did not return a manifest inventory.')}</p>
                    <button class="admin-button admin-button--secondary admin-button--small" type="button" data-coverage-action="retry" data-id="${escapeAttribute(file.id)}"${state.uploading ? ' disabled' : ''}>Retry analysis</button>
                  </div>
                ` : ''}
              </section>
              <section>
                <header><span>${icon('document')}</span><div><strong>Evidence references</strong><small>${escapeHtml(file.evidence.source || 'No source adapter')}</small></div></header>
                ${renderArtifacts(file)}
                ${renderConversionCompatibility(file)}
              </section>
            </div>
          </td>
        </tr>
      `;
    }

    function renderFileRows(files) {
      return files.map((file) => {
        const expanded = state.expanded.has(file.id);
        const downloading = state.downloading.has(file.id);
        return `
          <tr class="coverage-file-row is-${escapeAttribute(file.attentionType)}">
            <td>
              <div class="coverage-file-cell">
                <span class="coverage-file-mark">${icon('document')}</span>
                <div>
                  <strong>${escapeHtml(file.name)}</strong>
                  <small>${escapeHtml(file.sourceLabel)} · ${escapeHtml(formatBytes(file.processing.sizeBytes))} · ${escapeHtml(file.id.slice(0, 8))}</small>
                  ${attentionBadge(file)}
                </div>
              </div>
            </td>
            <td>
              <div class="coverage-scope-cell"><strong>${formatNumber(file.pages)}</strong><span>pages</span><strong>${formatNumber(file.frames)}</strong><span>frames</span></div>
            </td>
            <td>${renderCoverageMeter(file)}</td>
            <td>${renderFeatureCounts(file)}</td>
            <td>${visualStatus(file)}</td>
            <td>${evidenceState(file)}</td>
            <td class="coverage-drill-cell">
              <div class="coverage-row-actions">
                <button type="button" data-coverage-action="toggle-detail" data-id="${escapeAttribute(file.id)}" aria-expanded="${expanded}" aria-label="${expanded ? 'Collapse' : 'Inspect'} ${escapeAttribute(file.name)} evidence">
                  ${icon(expanded ? 'close' : 'arrow-right')}
                  <span>${expanded ? 'Close' : 'Inspect'}</span>
                </button>
                <button type="button" data-coverage-action="download" data-id="${escapeAttribute(file.id)}" aria-label="Download original ${escapeAttribute(file.name)}"${file.processing.sourceRetained && !downloading ? '' : ' disabled'} title="${escapeAttribute(file.processing.sourceRetained ? 'Download the retained original through the protected Admin route' : 'Original .fig source is not retained')}">
                  ${icon('document')}
                  <span>${downloading ? 'Preparing…' : file.processing.sourceRetained ? 'Download .fig' : 'Source unavailable'}</span>
                </button>
              </div>
            </td>
          </tr>
          ${expanded ? renderDetailRow(file) : ''}
        `;
      }).join('');
    }

    function renderNoResults() {
      return `
        <tr>
          <td colspan="7">
            <div class="coverage-empty-state is-filtered">
              <span>${icon('search')}</span>
              <strong>No files match these filters</strong>
              <p>Reset the filters or search for another file, feature, or evidence label.</p>
              <button class="admin-button admin-button--secondary admin-button--small" type="button" data-coverage-action="reset">Reset filters</button>
            </div>
          </td>
        </tr>
      `;
    }

    function renderFilters(filteredCount) {
      const count = activeFilterCount();
      return `
        <div class="coverage-filter-bar">
          <div class="admin-directory-search coverage-search">
            <label for="parityCoverageSearch">Find a file or feature</label>
            <div class="admin-directory-search-control">
              <span>${icon('search')}</span>
              <input id="parityCoverageSearch" class="admin-input" type="search" value="${escapeAttribute(state.filters.query)}" placeholder="File, unsupported feature, evidence label…" autocomplete="off" />
              ${state.filters.query ? `<button class="admin-directory-search-clear" type="button" data-coverage-action="clear-search" aria-label="Clear search">${icon('close')}</button>` : ''}
            </div>
          </div>
          <label class="admin-filter-field">
            <span>Attention</span>
            <select class="admin-select" data-coverage-filter="attention">
              ${option('all', 'All files', state.filters.attention)}
              ${option('regression', 'Claimed regressions', state.filters.attention)}
              ${option('capability_gap', 'Capability gaps', state.filters.attention)}
              ${option('waiting', 'Missing evidence', state.filters.attention)}
              ${option('clean', 'No flagged issue', state.filters.attention)}
            </select>
          </label>
          <label class="admin-filter-field">
            <span>Analysis state</span>
            <select class="admin-select" data-coverage-filter="processing">
              ${option('all', 'All states', state.filters.processing)}
              ${option('queued', 'Queued', state.filters.processing)}
              ${option('processing', 'Processing', state.filters.processing)}
              ${option('ready', 'Ready', state.filters.processing)}
              ${option('failed', 'Failed', state.filters.processing)}
            </select>
          </label>
          <label class="admin-filter-field">
            <span>Feature support</span>
            <select class="admin-select" data-coverage-filter="support">
              ${option('all', 'All support states', state.filters.support)}
              ${option('supported', 'Fully supported', state.filters.support)}
              ${option('partial', 'Has partial support', state.filters.support)}
              ${option('unsupported', 'Has unsupported', state.filters.support)}
              ${option('unknown', 'Unknown inventory', state.filters.support)}
            </select>
          </label>
          <label class="admin-filter-field">
            <span>Visual parity</span>
            <select class="admin-select" data-coverage-filter="visual">
              ${option('all', 'All visual states', state.filters.visual)}
              ${option('pass', 'Parity pass', state.filters.visual)}
              ${option('watch', 'Needs review', state.filters.visual)}
              ${option('regression', 'Regression', state.filters.visual)}
              ${option('unverified', 'No evidence', state.filters.visual)}
            </select>
          </label>
          <label class="admin-filter-field coverage-sort-field">
            <span>Sort</span>
            <select class="admin-select" data-coverage-filter="sort">
              ${option('attention', 'Needs attention', state.filters.sort)}
              ${option('severity', 'Diff severity', state.filters.sort)}
              ${option('coverage_asc', 'Coverage: low first', state.filters.sort)}
              ${option('coverage_desc', 'Coverage: high first', state.filters.sort)}
              ${option('evidence', 'Latest evidence', state.filters.sort)}
              ${option('status', 'Analysis state', state.filters.sort)}
              ${option('name', 'File name', state.filters.sort)}
            </select>
          </label>
          <button class="admin-button admin-button--ghost coverage-reset" type="button" data-coverage-action="reset"${count ? '' : ' disabled'}>
            ${icon('close')}<span>Reset</span>${count ? `<em>${count}</em>` : ''}
          </button>
          <div class="coverage-filter-status">
            <span>${icon('search')}</span>
            <div><strong>${formatNumber(filteredCount)} matching files</strong><small>Unsupported support gaps and claimed regressions remain separate dimensions.</small></div>
          </div>
        </div>
      `;
    }

    function renderPagination(page) {
      if (!page.total) return '';
      return `
        <footer class="coverage-pagination">
          <span>Showing <strong>${formatNumber(page.start)}–${formatNumber(page.end)}</strong> of <strong>${formatNumber(page.total)}</strong></span>
          <div>
            <button class="admin-button admin-button--ghost admin-button--small" type="button" data-coverage-action="page" data-page="${page.page - 1}"${page.page <= 1 ? ' disabled' : ''}>Previous</button>
            <span>Page ${formatNumber(page.page)} of ${formatNumber(page.pageCount)}</span>
            <button class="admin-button admin-button--ghost admin-button--small" type="button" data-coverage-action="page" data-page="${page.page + 1}"${page.page >= page.pageCount ? ' disabled' : ''}>Next</button>
          </div>
        </footer>
      `;
    }

    function renderEmptyDataset() {
      return `
        <section class="coverage-empty-dataset">
          <span class="coverage-empty-illustration">${icon('target')}</span>
          <p class="admin-eyebrow">Local corpus is empty</p>
          <h2>Add your first .fig file to build manifest coverage.</h2>
          <p>Use the import control above to add one file or a batch. Records move through queued, processing, ready, or failed states; successful imports show page, frame, and support inventory counts here. Visual parity evidence will appear once a separate capture result is imported.</p>
          <div class="coverage-empty-contract">
            <code>.fig upload</code>
            <span>→</span>
            <code>manifest</code>
            <span>→</span>
            <code>feature inventory</code>
            <span>→</span>
            <code>parity evidence later</code>
          </div>
          <button class="admin-button admin-button--secondary" type="button" data-coverage-action="choose-files">${icon('plus')} Add .fig files</button>
        </section>
      `;
    }

    function renderData() {
      const allSummary = model.summarizeFiles(state.dataset.files);
      const filtered = model.filterAndSortFiles(state.dataset.files, state.filters);
      const page = model.paginateFiles(filtered, state.page, state.pageSize);
      state.page = page.page;

      container.innerHTML = `
        ${renderHeader(allSummary)}
        ${state.dataset.files.length ? `
          <section class="admin-panel coverage-table-panel">
            <header class="coverage-table-header">
              <div>
                <p class="admin-eyebrow">File-level evidence matrix</p>
                <h2>Managed Figma corpus</h2>
                <p>Coverage comes from decoded manifest feature hits: risky and metadata-only paths count as unsupported, unknown is excluded from the denominator, and partial support receives half weight. Visual status remains independent.</p>
              </div>
              <span class="coverage-read-only">${icon('check')} Manifest analysis only</span>
            </header>
            ${renderFilters(filtered.length)}
            <div class="coverage-table-shell">
              <table class="coverage-table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Scope</th>
                    <th>Coverage</th>
                    <th>Feature support</th>
                    <th>Visual parity</th>
                    <th>Last run / evidence</th>
                    <th><span class="sr-only">Drill down</span></th>
                  </tr>
                </thead>
                <tbody>${page.items.length ? renderFileRows(page.items) : renderNoResults()}</tbody>
              </table>
            </div>
            ${renderPagination(page)}
          </section>
        ` : renderEmptyDataset()}
      `;
    }

    function renderLoading() {
      container.innerHTML = `
        <section class="coverage-loading">
          <span>${icon('target')}</span>
          <div><strong>Loading parity corpus…</strong><small>Reading authenticated local corpus records.</small></div>
        </section>
      `;
    }

    function renderError() {
      container.innerHTML = `
        <section class="coverage-empty-dataset is-error">
          <span class="coverage-empty-illustration">${icon('alert-circle')}</span>
          <p class="admin-eyebrow">Corpus service unavailable</p>
          <h2>Parity corpus records could not be loaded.</h2>
          <p>${escapeHtml(state.error || 'The authenticated local corpus endpoint returned an invalid response.')} Confirm the converter and Admin API are running, then use the page-level refresh action.</p>
          <button class="admin-button admin-button--secondary" type="button" data-coverage-action="reload">Retry</button>
        </section>
      `;
    }

    function render() {
      if (state.loading && !state.dataset) return renderLoading();
      if (state.error && !state.dataset) return renderError();
      return renderData();
    }

    async function requestResponse(path, init = {}) {
      const headers = new Headers(options.headers || {});
      new Headers(init.headers || {}).forEach((value, key) => headers.set(key, value));
      let response;
      try {
        response = await fetch(`${apiBase}${path}`, {
          ...init,
          headers,
          cache: 'no-store',
        });
      } catch (error) {
        throw new Error(error && error.message ? error.message : 'Could not reach the local corpus service.');
      }
      return response;
    }

    async function requestJson(path, init = {}) {
      const response = await requestResponse(path, init);
      const text = await response.text();
      let payload = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          payload = { raw: text };
        }
      }
      if (!response.ok) {
        const message = payload && (payload.error || payload.message || payload.raw);
        throw new Error(message || `Parity corpus request failed (${response.status}).`);
      }
      return payload;
    }

    async function readData() {
      if (typeof options.loadData === 'function') return options.loadData();
      return requestJson(apiPath);
    }

    function schedulePoll() {
      globalThis.clearTimeout(state.pollTimer);
      state.pollTimer = null;
      const pending = state.dataset?.files.some((file) => ['queued', 'processing'].includes(file.processing.status));
      if (!pending) return;
      state.pollTimer = globalThis.setTimeout(() => {
        load({ silent: true }).catch(() => {});
      }, Number(options.pollInterval) || 1800);
    }

    async function load({ silent = false } = {}) {
      if (state.loading) return;
      state.loading = true;
      state.error = '';
      if (!silent) render();
      try {
        state.dataset = model.normalizeDataset(await readData());
        if (!silent) state.page = 1;
      } catch (error) {
        state.error = error && error.message ? error.message : 'Parity evidence could not be loaded.';
        if (typeof options.onError === 'function') options.onError(state.error);
      } finally {
        state.loading = false;
        render();
        schedulePoll();
      }
    }

    function validateSelectedFiles(fileList) {
      const files = Array.from(fileList || []);
      if (!files.length) return [];
      if (files.length > MAX_SELECTION_FILES) {
        throw new Error(`Select at most ${MAX_SELECTION_FILES} files per import.`);
      }
      const invalid = files.find((file) => !String(file.name || '').toLowerCase().endsWith('.fig'));
      if (invalid) throw new Error(`${invalid.name || 'Selected file'} is not a .fig file.`);
      const tooLarge = files.find((file) => Number(file.size) > MAX_CLIENT_FILE_BYTES);
      if (tooLarge) throw new Error(`${tooLarge.name} exceeds the 750 MiB per-file limit.`);
      const empty = files.find((file) => Number(file.size) <= 0);
      if (empty) throw new Error(`${empty.name} is empty.`);
      return files;
    }

    async function uploadFiles(fileList) {
      if (state.uploading) return;
      let files;
      try {
        files = validateSelectedFiles(fileList);
      } catch (error) {
        state.uploadNotice = { tone: 'error', message: error.message || 'The selected files are invalid.' };
        render();
        return;
      }
      if (!files.length) return;

      state.uploading = true;
      state.uploadNotice = null;
      state.uploadProgress = { completed: 0, total: files.length, current: files[0].name };
      render();
      let imported = 0;
      let duplicates = 0;
      const failures = [];

      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        state.uploadProgress = {
          completed: index,
          total: files.length,
          current: file.name,
        };
        render();
        const body = new FormData();
        body.append('file', file, file.name);
        try {
          const payload = await requestJson(apiPath, { method: 'POST', body });
          if (payload?.duplicate) duplicates += 1;
          else imported += 1;
        } catch (error) {
          failures.push(`${file.name}: ${error.message || 'upload failed'}`);
        }
      }

      state.uploadProgress = {
        completed: files.length,
        total: files.length,
        current: 'Complete',
      };
      state.uploading = false;
      state.uploadNotice = failures.length
        ? {
          tone: 'error',
          message: `${imported} queued, ${duplicates} duplicates, ${failures.length} failed. ${failures.slice(0, 2).join(' ')}`,
        }
        : {
          tone: 'success',
          message: `${imported} file${imported === 1 ? '' : 's'} queued${duplicates ? `; ${duplicates} duplicate${duplicates === 1 ? '' : 's'} already in the corpus` : ''}.`,
        };
      await load({ silent: true });
    }

    async function retryRecord(recordId) {
      if (state.uploading) return;
      state.uploading = true;
      state.uploadNotice = { tone: 'info', message: 'Queueing the failed record again…' };
      render();
      try {
        await requestJson(`${apiPath}/${encodeURIComponent(recordId)}/retry`, { method: 'POST' });
        state.uploadNotice = { tone: 'success', message: 'Failed record queued for another manifest analysis.' };
      } catch (error) {
        state.uploadNotice = { tone: 'error', message: error.message || 'Could not retry this record.' };
      } finally {
        state.uploading = false;
        await load({ silent: true });
      }
    }

    async function downloadRecord(recordId) {
      if (state.downloading.has(recordId)) return;
      const file = state.dataset?.files.find((record) => record.id === recordId);
      if (!file?.processing.sourceRetained) {
        state.uploadNotice = {
          tone: 'error',
          message: 'The original .fig source is not retained, so this record cannot be downloaded.',
        };
        render();
        return;
      }
      state.downloading.add(recordId);
      render();
      try {
        const response = await requestResponse(`${apiPath}/${encodeURIComponent(recordId)}/source`);
        if (!response.ok) {
          let message = '';
          try {
            const payload = await response.json();
            message = payload?.error || payload?.message || '';
          } catch {
            message = '';
          }
          throw new Error(message || `Download failed (${response.status}).`);
        }
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = file.name.toLowerCase().endsWith('.fig') ? file.name : `${file.name}.fig`;
        anchor.hidden = true;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
        state.uploadNotice = {
          tone: 'success',
          message: `${file.name} downloaded from the protected Admin corpus route.`,
        };
      } catch (error) {
        state.uploadNotice = {
          tone: 'error',
          message: error.message || 'The original .fig file could not be downloaded.',
        };
      } finally {
        state.downloading.delete(recordId);
        render();
      }
    }

    function resetFilters() {
      state.filters = {
        query: '',
        attention: 'all',
        support: 'all',
        visual: 'all',
        processing: 'all',
        sort: 'attention',
      };
      state.page = 1;
      render();
    }

    function bind() {
      container.addEventListener('input', (event) => {
        if (event.target.id !== 'parityCoverageSearch') return;
        state.filters.query = event.target.value;
        state.page = 1;
        render();
        const nextInput = container.querySelector('#parityCoverageSearch');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(state.filters.query.length, state.filters.query.length);
        }
      });

      container.addEventListener('change', (event) => {
        if (event.target.id === 'parityCorpusFiles') {
          uploadFiles(event.target.files).catch((error) => {
            state.uploading = false;
            state.uploadNotice = { tone: 'error', message: error.message || 'Could not import the selected files.' };
            render();
          });
          return;
        }
        const field = event.target.closest('[data-coverage-filter]');
        if (!field) return;
        state.filters[field.dataset.coverageFilter] = field.value;
        state.page = 1;
        render();
      });

      container.addEventListener('click', (event) => {
        const button = event.target.closest('[data-coverage-action]');
        if (!button) return;
        const action = button.dataset.coverageAction;
        if (action === 'choose-files') {
          container.querySelector('#parityCorpusFiles')?.click();
        } else if (action === 'download') {
          downloadRecord(button.dataset.id).catch(() => {});
        } else if (action === 'retry') {
          retryRecord(button.dataset.id).catch(() => {});
        } else if (action === 'reload') {
          load().catch(() => {});
        } else if (action === 'toggle-detail') {
          const id = button.dataset.id;
          if (state.expanded.has(id)) state.expanded.delete(id);
          else state.expanded.add(id);
          render();
          const nextButton = container.querySelector(`[data-coverage-action="toggle-detail"][data-id="${CSS.escape(id)}"]`);
          if (nextButton) nextButton.focus();
        } else if (action === 'page') {
          state.page = Number(button.dataset.page) || 1;
          render();
          container.querySelector('.coverage-table-panel')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        } else if (action === 'clear-search') {
          state.filters.query = '';
          state.page = 1;
          render();
          container.querySelector('#parityCoverageSearch')?.focus();
        } else if (action === 'reset') {
          resetFilters();
        }
      });

      container.addEventListener('dragover', (event) => {
        const dropzone = event.target.closest('[data-coverage-dropzone]');
        if (!dropzone || state.uploading) return;
        event.preventDefault();
        dropzone.classList.add('is-dragging');
      });

      container.addEventListener('dragleave', (event) => {
        const dropzone = event.target.closest('[data-coverage-dropzone]');
        if (!dropzone || dropzone.contains(event.relatedTarget)) return;
        dropzone.classList.remove('is-dragging');
      });

      container.addEventListener('drop', (event) => {
        const dropzone = event.target.closest('[data-coverage-dropzone]');
        if (!dropzone || state.uploading) return;
        event.preventDefault();
        dropzone.classList.remove('is-dragging');
        uploadFiles(event.dataTransfer?.files).catch((error) => {
          state.uploading = false;
          state.uploadNotice = { tone: 'error', message: error.message || 'Could not import the dropped files.' };
          render();
        });
      });
    }

    async function start() {
      if (!state.started) {
        state.started = true;
        bind();
      }
      await load();
      return Boolean(state.dataset);
    }

    return {
      getState: () => state,
      refresh: load,
      resetFilters,
      start,
      uploadFiles,
    };
  }

  return { create };
});
