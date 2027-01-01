(function (root, factory) {
  root.ParityOpsDashboard = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_BASE_URL = 'http://127.0.0.1:8125';
  const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
  const TERMINAL_AGENT_STATUSES = new Set(['completed', 'failed', 'stopped']);
  const ACTIVE_TASK_STATUSES = new Set(['todo', 'in_progress', 'blocked', 'review']);

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function formatDateTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  function formatRelativeTime(value) {
    if (!value) return 'never';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    const seconds = Math.round((date.getTime() - Date.now()) / 1000);
    const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    if (Math.abs(seconds) < 60) return formatter.format(seconds, 'second');
    const minutes = Math.round(seconds / 60);
    if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 24) return formatter.format(hours, 'hour');
    return formatter.format(Math.round(hours / 24), 'day');
  }

  function formatStatus(value) {
    return String(value || 'unknown').replaceAll('_', ' ');
  }

  function splitLines(value) {
    return String(value || '')
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  function serializeForm(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function icon(name, options = {}) {
    return typeof globalThis !== 'undefined'
      && globalThis.AdminIcons
      && typeof globalThis.AdminIcons.svg === 'function'
      ? globalThis.AdminIcons.svg(name, options)
      : '';
  }

  function progressBar(value, tone = '') {
    const percent = Math.max(0, Math.min(100, Number(value) || 0));
    return `
      <div class="parity-progress${tone ? ` is-${escapeHtml(tone)}` : ''}" aria-label="${percent}%">
        <span style="width:${percent}%"></span>
      </div>
    `;
  }

  function badge(value, tone = value) {
    return `<span class="parity-badge is-${escapeHtml(String(tone || '').replaceAll('_', '-'))}">${escapeHtml(formatStatus(value))}</span>`;
  }

  function field(label, name, value = '', options = {}) {
    const help = options.help ? `<small>${escapeHtml(options.help)}</small>` : '';
    if (options.textarea) {
      return `
        <label class="parity-field">
          <span>${escapeHtml(label)}</span>
          <textarea name="${escapeHtml(name)}" rows="${options.rows || 4}" ${options.required ? 'required' : ''} placeholder="${escapeHtml(options.placeholder || '')}">${escapeHtml(value)}</textarea>
          ${help}
        </label>
      `;
    }
    if (Array.isArray(options.options)) {
      return `
        <label class="parity-field">
          <span>${escapeHtml(label)}</span>
          <select name="${escapeHtml(name)}" ${options.required ? 'required' : ''}>
            ${options.options.map((entry) => {
              const optionValue = typeof entry === 'string' ? entry : entry.value;
              const optionLabel = typeof entry === 'string' ? formatStatus(entry) : entry.label;
              return `<option value="${escapeHtml(optionValue)}" ${String(optionValue) === String(value) ? 'selected' : ''}>${escapeHtml(optionLabel)}</option>`;
            }).join('')}
          </select>
          ${help}
        </label>
      `;
    }
    return `
      <label class="parity-field">
        <span>${escapeHtml(label)}</span>
        <input
          name="${escapeHtml(name)}"
          type="${escapeHtml(options.type || 'text')}"
          value="${escapeHtml(value)}"
          ${options.required ? 'required' : ''}
          ${options.min != null ? `min="${escapeHtml(options.min)}"` : ''}
          ${options.max != null ? `max="${escapeHtml(options.max)}"` : ''}
          ${options.step != null ? `step="${escapeHtml(options.step)}"` : ''}
          placeholder="${escapeHtml(options.placeholder || '')}"
        />
        ${help}
      </label>
    `;
  }

  function create(options = {}) {
    const baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
    const container = document.getElementById(options.containerId || 'parityOpsConsole');
    if (!container) throw new Error('Parity Ops container was not found.');

    const state = {
      data: null,
      selectedGoalId: '',
      selectedTaskId: '',
      loading: false,
      started: false,
      available: false,
      eventSource: null,
      refreshTimer: 0,
      fallbackTimer: 0,
      refreshQueued: false,
      streamState: 'connecting',
      lastSyncAt: '',
      launchState: null,
      currentChatState: null,
      dialogSubmit: null,
    };

    function isLocalPage() {
      return LOCAL_HOSTS.has(window.location.hostname);
    }

    async function request(path, init = {}) {
      const headers = new Headers(init.headers || {});
      if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      const response = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers,
        cache: 'no-store',
      });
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
        throw new Error(payload && payload.error ? payload.error : `Parity Ops request failed (${response.status}).`);
      }
      return payload;
    }

    function requestSync(path, init = {}) {
      const request = new XMLHttpRequest();
      request.open(init.method || 'GET', `${baseUrl}${path}`, false);
      const headers = new Headers(init.headers || {});
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'text/plain;charset=UTF-8');
      }
      headers.forEach((value, name) => request.setRequestHeader(name, value));
      request.send(init.body || null);
      let payload = null;
      if (request.responseText) {
        try {
          payload = JSON.parse(request.responseText);
        } catch {
          payload = { raw: request.responseText };
        }
      }
      if (request.status < 200 || request.status >= 300) {
        throw new Error(payload && payload.error
          ? payload.error
          : `Parity Ops request failed (${request.status || 'network error'}).`);
      }
      return payload;
    }

    async function probe() {
      if (!isLocalPage()) return false;
      try {
        const result = await request('/healthz');
        return Boolean(result && result.local_only && result.mode === 'local-staging');
      } catch {
        return false;
      }
    }

    function selectedGoal() {
      if (!state.data) return null;
      return state.data.goals.find((goal) => goal.id === state.selectedGoalId) || state.data.goals[0] || null;
    }

    function selectedTask() {
      const goal = selectedGoal();
      if (!goal) return null;
      return goal.tasks.find((task) => task.id === state.selectedTaskId) || goal.tasks[0] || null;
    }

    function syncSelection() {
      const goals = state.data ? state.data.goals : [];
      if (!goals.some((goal) => goal.id === state.selectedGoalId)) {
        state.selectedGoalId = goals.find((goal) => goal.status === 'active')?.id || goals[0]?.id || '';
      }
      const goal = selectedGoal();
      if (!goal || !goal.tasks.some((task) => task.id === state.selectedTaskId)) {
        state.selectedTaskId = goal?.tasks.find((task) => ACTIVE_TASK_STATUSES.has(task.status))?.id
          || goal?.tasks[0]?.id
          || '';
      }
    }

    function activeAgentForTask(taskId) {
      if (!taskId || !state.data) return null;
      return (state.data.agents || []).find((agent) =>
        agent.task_id === taskId && !TERMINAL_AGENT_STATUSES.has(agent.status)) || null;
    }

    function queuedHandoffForTask(taskId) {
      if (!taskId || !state.data) return null;
      return (state.data.handoffs || []).find((handoff) =>
        handoff.task_id === taskId && handoff.effective_status === 'queued') || null;
    }

    function claimedHandoffForTask(taskId) {
      if (!taskId || !state.data) return null;
      return (state.data.handoffs || []).find((handoff) =>
        handoff.task_id === taskId && handoff.effective_status === 'claimed') || null;
    }

    function connectedMcpClients() {
      if (!state.data) return [];
      return (state.data.clients || []).filter((client) =>
        client.kind === 'mcp' && client.effective_status === 'connected');
    }

    function agenticPreflight() {
      return state.data?.preflight || {
        ready: false,
        checking: true,
        checks: [],
        problems: ['Connection preflight has not completed.'],
      };
    }

    function nextTodo(task) {
      return task?.todos.find((todo) => !todo.done) || null;
    }

    function pendingDecisionForAgent(agentId) {
      if (!agentId || !state.data) return null;
      return (state.data.decisions || []).find((decision) =>
        decision.agent_id === agentId && decision.status === 'pending') || null;
    }

    function pendingDirectiveForAgent(agentId) {
      if (!agentId || !state.data) return null;
      return (state.data.directives || []).find((directive) =>
        directive.agent_id === agentId && directive.status === 'pending') || null;
    }

    function launchStateForTask(task) {
      if (!task) {
        return {
          disabled: true,
          label: 'Create a task first',
          detail: 'Autopilot needs an active task contract.',
          tone: 'muted',
        };
      }
      const agent = activeAgentForTask(task.id);
      if (agent) {
        return {
          disabled: true,
          label: 'Codex is working',
          detail: agent.current_step || agent.last_message || 'The task is actively claimed.',
          tone: agent.status === 'blocked' ? 'warning' : 'live',
          agent,
        };
      }
      if (task.status === 'done' || task.status === 'cancelled') {
        return {
          disabled: true,
          label: task.status === 'done' ? 'Task completed' : 'Task cancelled',
          detail: 'Select another active task to launch.',
          tone: task.status === 'done' ? 'success' : 'muted',
        };
      }
      const preflight = agenticPreflight();
      if (preflight.checking) {
        return {
          disabled: true,
          label: 'Checking Codex…',
          detail: 'Verifying the project MCP server and agent tool contract.',
          tone: 'warning',
        };
      }
      if (!preflight.ready) {
        return {
          disabled: true,
          label: 'Fix Codex connection',
          detail: preflight.problems?.[0] || 'The project MCP preflight is failing.',
          tone: 'error',
        };
      }
      const queued = queuedHandoffForTask(task.id);
      const canReopen = queued
        && state.launchState?.handoffId === queued.id
        && state.launchState?.deepLink;
      return {
        disabled: false,
        label: canReopen ? 'Open again' : queued ? 'Replace Codex link' : 'Start in Codex',
        detail: queued
          ? canReopen
            ? 'The exact queued handoff is still available in this page session.'
            : 'The previous one-time token is unavailable here; create a fresh exact handoff.'
          : 'Opens Codex with this exact goal, task, and @Chrome workflow.',
        tone: queued ? 'warning' : 'ready',
        handoff: queued,
        canReopen,
      };
    }

    function streamLabel() {
      if (state.streamState === 'live') return 'Live event stream';
      if (state.streamState === 'retrying') return 'Reconnecting events';
      if (state.streamState === 'offline') return 'Event stream offline';
      return 'Connecting events';
    }

    function hasCurrentChatIntegration() {
      return typeof window.PARITY_OPS_SEND_TO_CURRENT_CHAT === 'function';
    }

    function currentChatActionLabel() {
      return hasCurrentChatIntegration() ? 'Insert into current chat' : 'Copy for current chat';
    }

    function buildCurrentChatPrompt(goal, task) {
      const pendingTodos = (task.todos || []).filter((todo) => !todo.done).map((todo) => `- ${todo.text}`);
      const ownerPaths = (task.owner_paths || []).map((ownerPath) => `- ${ownerPath}`);
      const validations = (task.validation_commands || []).map((command) => `- ${command}`);
      return `Continue this exact Parity Ops mission in this current Codex session.

Repository: ${state.data?.service?.repoRoot || 'Use the current repository'}
Goal: ${goal.title}
Goal ID: ${goal.id}
Task: ${task.title}
Task ID: ${task.id}

Task context:
${task.description || goal.description || 'Use the complete task contract returned by Parity Ops.'}

Acceptance criteria:
${task.acceptance || 'Complete the task against its evidence and validation gates.'}

${ownerPaths.length ? `Owner paths:\n${ownerPaths.join('\n')}\n\n` : ''}${pendingTodos.length ? `Remaining todos:\n${pendingTodos.join('\n')}\n\n` : ''}${validations.length ? `Validation commands:\n${validations.join('\n')}\n\n` : ''}First call parity_dashboard. Then call parity_start_agent with name "Codex · ${goal.title}", goal_id "${goal.id}", task_id "${task.id}", and a concrete current_step. Attach this current session; do not open another task.

After registration, read the returned goal and task contract, keep agent heartbeats and evidence current, work autonomously through the remaining todos, and stop only when the task is complete or a real blocker requires me.`;
    }

    async function copyText(value) {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, textarea.value.length);
      const copied = document.execCommand('copy');
      textarea.remove();
      if (copied) return;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return;
      }
      throw new Error('The browser could not copy the current task prompt.');
    }

    function openCodexDeepLink(url) {
      if (typeof window.PARITY_OPS_OPEN_CODEX === 'function') {
        window.PARITY_OPS_OPEN_CODEX(url);
        return;
      }
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    }

    function renderEmpty() {
      container.innerHTML = `
        <section class="parity-empty">
          <span aria-hidden="true">${icon('target')}</span>
          <h2>No parity goals yet</h2>
          <p>Compose an executable mission or seed the workspace from the checked-in product maturity catalog.</p>
          <div>
            <button class="admin-button admin-button--primary" type="button" data-parity-action="compose-mission">Compose mission</button>
            <button class="admin-button admin-button--secondary" type="button" data-parity-action="seed">Seed maturity goals</button>
            <button class="admin-button admin-button--ghost" type="button" data-parity-action="create-goal">Create goal only</button>
          </div>
        </section>
      `;
    }

    function renderSummary() {
      const summary = state.data.summary;
      const measurement = state.data.measurement || {};
      const exactParity = measurement.exactParity || {};
      const inventory = measurement.inventory || {};
      const proof = measurement.proof || {};
      const validation = measurement.validation || {};
      const assessment = measurement.assessment || {};
      const workflow = measurement.workflow || summary;
      const mcpClients = connectedMcpClients();
      const preflight = agenticPreflight();
      const task = selectedTask();
      const launch = launchStateForTask(task);
      const proofIsHistorical = Number(proof.staleMatrixCount) > 0;
      const proofValue = Number(proof.totalRows) > 0
        ? Number(proofIsHistorical
          ? proof.historicalRecordedProofPercent
          : proof.currentRecordedProofPercent) || 0
        : null;
      const proofDomain = Array.isArray(proof.domains) ? proof.domains[0] : null;
      const validationValue = validation.running
        ? 'Running…'
        : `${Number(validation.freshPassing) || 0}/${Number(validation.total) || 0}`;
      const validationTone = validation.state === 'passing' ? 'success' : 'warning';
      const validationDetail = validation.total
        ? `Last recorded ${Number(validation.recordedPassing) || 0}/${Number(validation.total) || 0} passing · ${validation.stale ? 'stale' : 'current'}${validation.lastRunCompletedAt ? ` ${formatRelativeTime(validation.lastRunCompletedAt)}` : ''}`
        : 'No automatic validation snapshot is available.';
      const assessmentDetail = assessment.available
        ? `Audited maturity ${assessment.score}% · ${assessment.lastVerified || 'undated'}${assessment.stale ? ' · stale' : ''} · not measured parity`
        : 'No audited implementation assessment is available.';
      const launchMessage = state.launchState && state.launchState.taskId === task?.id ? `
        <div class="parity-launch-notice is-${escapeHtml(state.launchState.tone || 'info')}">
          <div>
            <strong>${escapeHtml(state.launchState.title)}</strong>
            <span>${escapeHtml(state.launchState.message)}</span>
          </div>
          <div>
            ${state.launchState.deepLink
              ? '<button class="admin-button admin-button--glass admin-button--small" type="button" data-parity-action="reopen-codex">Open again</button>'
              : ''}
            ${state.launchState.prompt
              ? '<button class="admin-button admin-button--glass admin-button--small" type="button" data-parity-action="copy-launch-prompt">Copy prompt</button>'
              : ''}
          </div>
        </div>
      ` : '';
      const currentChatMessage = state.currentChatState && state.currentChatState.taskId === task?.id ? `
        <div class="parity-current-chat-notice is-${escapeHtml(state.currentChatState.tone || 'success')}">
          <span class="parity-current-chat-icon" aria-hidden="true">${icon(state.currentChatState.inserted ? 'sparkles' : 'copy')}</span>
          <div>
            <strong>${escapeHtml(state.currentChatState.title)}</strong>
            <span>${escapeHtml(state.currentChatState.message)}</span>
          </div>
          <div class="parity-current-chat-actions">
            <button class="admin-button admin-button--glass admin-button--small" type="button" data-parity-action="copy-current-chat-prompt">${state.currentChatState.inserted ? 'Insert again' : 'Copy again'}</button>
            <button class="admin-button admin-button--ghost admin-button--small" type="button" data-parity-action="launch-selected" ${launch.disabled ? 'disabled' : ''}>New task instead</button>
          </div>
        </div>
      ` : '';
      return `
        <section class="parity-hero">
          <div class="parity-hero-copy">
            <div class="parity-live-row">
              <span class="parity-live-badge is-${escapeHtml(state.streamState)}"><i aria-hidden="true"></i>${escapeHtml(streamLabel())}</span>
              <span>${escapeHtml(mcpClients.length)} Codex MCP client(s) · ${escapeHtml(summary.activeAgents || 0)} active agent(s) · ${escapeHtml(summary.pendingDecisions || 0)} decision(s) · synced ${escapeHtml(formatRelativeTime(state.lastSyncAt))}</span>
            </div>
            <p class="admin-eyebrow">Current-session command deck</p>
            <h2>Pick a mission. Keep this chat.</h2>
            <p>
              Send the exact goal and task into this open Codex conversation, or launch an isolated task when the work deserves a separate thread.
            </p>
            <div class="parity-hero-actions">
              <button class="admin-button admin-button--light" type="button" data-parity-action="send-current-chat">${icon('copy')}<span>${escapeHtml(currentChatActionLabel())}</span></button>
              <button class="admin-button admin-button--secondary" type="button" data-parity-action="launch-selected" ${launch.disabled ? 'disabled' : ''}>${escapeHtml(launch.label)}</button>
              <button class="admin-button admin-button--secondary" type="button" data-parity-action="compose-mission">Compose mission</button>
              <button class="admin-button admin-button--secondary" type="button" data-parity-action="create-task">New task</button>
            </div>
            <small class="parity-launch-hint is-${escapeHtml(launch.tone)}">Current chat preserves this conversation. New task: ${escapeHtml(launch.detail)}</small>
            ${currentChatMessage}
            ${launchMessage}
          </div>
          <div class="parity-summary-grid">
            <article class="is-${escapeHtml(exactParity.state || 'unavailable')}" title="${escapeHtml(exactParity.reason || 'A complete proof-gated inventory is required before an exact parity score can be shown.')}" >
              <span>Exact Figma parity</span>
              <strong class="is-text">${escapeHtml(exactParity.display || 'Not scored')}</strong>
              <small>Full-spectrum evidence ${escapeHtml(inventory.measurementReadyCoveragePercent || 0)}% · atomic ledgers ${escapeHtml(inventory.ledgerCoveragePercent || 0)}%</small>
              <small>${escapeHtml(assessmentDetail)}</small>
            </article>
            <article class="${proofIsHistorical ? 'is-historical' : 'is-current'}">
              <span>${proofIsHistorical ? 'Last audited proof' : 'Current verified floor'}</span>
              <strong>${proofValue == null ? '—' : `${escapeHtml(proofValue)}%`}</strong>
              ${proofValue == null ? '' : progressBar(proofValue, proofIsHistorical ? 'warning' : 'success')}
              <small>${escapeHtml(proof.verifiedRows || 0)}/${escapeHtml(proof.totalRows || 0)} recorded rows verified${proofDomain?.checkedAt ? ` · ${escapeHtml(proofDomain.checkedAt)}` : ''}${proofIsHistorical ? ' · historical only' : ''}</small>
            </article>
            <article class="is-${escapeHtml(validation.state || 'unavailable')}">
              <span>Fresh automated checks</span>
              <strong class="${validation.running ? 'is-text' : ''}">${escapeHtml(validationValue)}</strong>
              ${validation.total ? progressBar(validation.freshCoveragePercent || 0, validationTone) : ''}
              <small>${escapeHtml(validationDetail)}${validation.reviewRequired ? ` · ${escapeHtml(validation.reviewCapabilityCount || 0)} domain(s) need review` : ''}</small>
              <button class="admin-button admin-button--glass admin-button--small parity-summary-action" type="button" data-parity-action="refresh-evidence" ${validation.running ? 'disabled' : ''}>${validation.running ? 'Checks are running' : 'Run fresh checks'}</button>
            </article>
            <article>
              <span>Execution workflow</span>
              <strong>${escapeHtml(workflow.progress || 0)}%</strong>
              ${progressBar(workflow.progress || 0, 'purple')}
              <small>${escapeHtml(workflow.completedTasks || 0)}/${escapeHtml(workflow.tasks || 0)} task(s) done · parity gap ${escapeHtml(workflow.parityGap ?? 0)}% · evidence gap ${escapeHtml(workflow.evidenceGap ?? 0)}%</small>
              <small>${escapeHtml(summary.pendingDirectives || 0)} directive(s) · ${escapeHtml(preflight.ready ? 'Codex ready' : 'connection blocked')}</small>
            </article>
          </div>
        </section>
      `;
    }

    function renderGoalCard(goal) {
      const task = goal.tasks.find((entry) => ACTIVE_TASK_STATUSES.has(entry.status))
        || goal.tasks.find((entry) => entry.status === 'review')
        || goal.tasks[0]
        || null;
      return `
        <article class="parity-goal-card-shell${goal.id === state.selectedGoalId ? ' is-active' : ''}">
          <button
            type="button"
            class="parity-goal-card${goal.id === state.selectedGoalId ? ' is-active' : ''}"
            data-parity-action="select-goal"
            data-goal-id="${escapeHtml(goal.id)}"
          >
            <span class="parity-goal-card-top">
              ${badge(goal.priority, goal.priority.toLowerCase())}
              ${badge(goal.status)}
            </span>
            <strong>${escapeHtml(goal.title)}</strong>
            <small>${escapeHtml(goal.capability_id || 'Unmapped goal')}</small>
            ${progressBar(goal.progress)}
            <span class="parity-goal-card-meta">
              <b>${escapeHtml(goal.progress)}%</b>
              <em>P ${escapeHtml(goal.parity_gap)} · E ${escapeHtml(goal.evidence_gap)}</em>
            </span>
          </button>
          <button
            type="button"
            class="parity-goal-launch"
            data-parity-action="send-goal-to-chat"
            data-goal-id="${escapeHtml(goal.id)}"
            data-task-id="${escapeHtml(task?.id || '')}"
            aria-label="${escapeHtml(`Use ${goal.title} in current chat`)}"
            title="Use this goal and its active task in the current chat"
            ${task ? '' : 'disabled'}
          >${icon('copy')}</button>
        </article>
      `;
    }

    function renderGoalRail() {
      return `
        <aside class="parity-goal-rail">
          <header>
            <div>
              <p class="admin-eyebrow">Portfolio</p>
              <h3>Goals</h3>
              <small>${escapeHtml(state.data.goals.length)} missions · click ${icon('copy')} to send</small>
            </div>
            <button type="button" class="admin-icon-button" data-parity-action="create-goal" aria-label="Create goal">${icon('plus')}</button>
          </header>
          <div class="parity-goal-list">
            ${state.data.goals.map(renderGoalCard).join('')}
          </div>
        </aside>
      `;
    }

    function renderAutopilot(task) {
      const launch = launchStateForTask(task);
      const todo = nextTodo(task);
      const handoff = queuedHandoffForTask(task.id) || claimedHandoffForTask(task.id);
      const preflight = agenticPreflight();
      return `
        <section class="parity-autopilot is-${escapeHtml(launch.tone)}">
          <div class="parity-autopilot-heading">
            <div class="parity-autopilot-mark" aria-hidden="true">${icon('sparkles')}</div>
            <div>
              <p class="admin-eyebrow">Autopilot handoff</p>
              <h4>${escapeHtml(launch.label)}</h4>
              <p>${escapeHtml(launch.detail)}</p>
            </div>
            <button class="admin-button admin-button--primary" type="button" data-parity-action="launch-selected" ${launch.disabled ? 'disabled' : ''}>${escapeHtml(launch.label)}</button>
          </div>
          <div class="parity-autopilot-grid">
            <article class="${preflight.ready ? 'is-ready' : 'is-warning'}">
              <span>1</span>
              <div><strong>Project MCP</strong><small>${preflight.ready ? `${preflight.protocol?.toolCount || 0} tools verified` : preflight.problems?.[0] || 'Connection check required'}</small></div>
            </article>
            <article class="${handoff ? 'is-ready' : ''}">
              <span>2</span>
              <div><strong>Exact handoff</strong><small>${handoff ? `${formatStatus(handoff.effective_status)} · ${formatRelativeTime(handoff.requested_at)}` : 'One-time goal and task binding'}</small></div>
            </article>
            <article class="${launch.agent ? 'is-ready' : ''}">
              <span>3</span>
              <div><strong>Next action</strong><small>${escapeHtml(launch.agent?.current_step || todo?.text || 'Read the task contract and begin')}</small></div>
            </article>
          </div>
          <footer>
            <span>Codex opens with <code>@Chrome</code>. OpenAI requires one Send action before work begins.</span>
            ${handoff?.effective_status === 'queued'
              ? '<button type="button" class="admin-button admin-button--ghost admin-button--small" data-parity-action="cancel-handoff">Cancel waiting handoff</button>'
              : ''}
          </footer>
        </section>
      `;
    }

    function renderTodoList(task) {
      return `
        <section class="parity-task-section">
          <header>
            <div>
              <p class="admin-eyebrow">Mini workflow</p>
              <h4>Todo checklist</h4>
            </div>
            <button type="button" class="admin-button admin-button--ghost admin-button--small" data-parity-action="add-todo">Add todo</button>
          </header>
          <div class="parity-todo-list">
            ${task.todos.length ? task.todos.map((todo) => `
              <label class="parity-todo${todo.done ? ' is-done' : ''}">
                <input
                  type="checkbox"
                  data-parity-action="toggle-todo"
                  data-todo-id="${escapeHtml(todo.id)}"
                  ${todo.done ? 'checked' : ''}
                />
                <span>${escapeHtml(todo.text)}</span>
                <time>${escapeHtml(todo.done ? formatDateTime(todo.completed_at) : '')}</time>
              </label>
            `).join('') : '<div class="parity-inline-empty">No checklist items yet.</div>'}
          </div>
        </section>
      `;
    }

    function renderEvidence(task) {
      return `
        <section class="parity-task-section">
          <header>
            <div>
              <p class="admin-eyebrow">Proof</p>
              <h4>Evidence and validation</h4>
            </div>
            <div class="parity-section-actions">
              <button type="button" class="admin-button admin-button--ghost admin-button--small" data-parity-action="add-evidence">Add evidence</button>
              <button type="button" class="admin-button admin-button--ghost admin-button--small" data-parity-action="record-validation">Record validation</button>
            </div>
          </header>
          <div class="parity-evidence-list">
            ${task.evidence.slice(0, 8).map((entry) => `
              <article>
                ${badge(entry.kind, entry.status === 'passing' ? 'passing' : entry.kind)}
                <div>
                  <strong>${escapeHtml(entry.path || entry.command || entry.notes || 'Evidence record')}</strong>
                  <small>${escapeHtml(entry.notes || entry.status || formatDateTime(entry.created_at))}</small>
                </div>
              </article>
            `).join('') || '<div class="parity-inline-empty">No evidence recorded.</div>'}
          </div>
        </section>
      `;
    }

    function renderGate(task) {
      return `
        <section class="parity-gate${task.gate.canComplete ? ' is-ready' : ''}">
          <header>
            <div>
              <p class="admin-eyebrow">Completion gate</p>
              <h4>${task.gate.canComplete ? 'Ready to complete' : `${task.gate.failures.length} requirement(s) remain`}</h4>
            </div>
            ${badge(task.gate.canComplete ? 'ready' : 'blocked', task.gate.canComplete ? 'passing' : 'blocked')}
          </header>
          ${task.gate.failures.length
            ? `<ul>${task.gate.failures.map((failure) => `<li>${escapeHtml(failure)}</li>`).join('')}</ul>`
            : '<p>All checklist, parity, evidence, ownership, and validation requirements are satisfied.</p>'}
        </section>
      `;
    }

    function renderSelectedTask(task) {
      if (!task) {
        return `
          <section class="parity-task-detail parity-inline-empty">
            Create a task to begin the workflow.
          </section>
        `;
      }
      return `
        <section class="parity-task-detail">
          <header class="parity-task-detail-header">
            <div>
              <div class="parity-label-row">${badge(task.priority, task.priority.toLowerCase())}${badge(task.status)}</div>
              <h3>${escapeHtml(task.title)}</h3>
              <p>${escapeHtml(task.description || task.acceptance)}</p>
            </div>
            <div class="parity-task-score">
              <strong>${escapeHtml(task.progress)}%</strong>
              <span>task progress</span>
              ${progressBar(task.progress)}
            </div>
          </header>
          <div class="parity-gap-grid">
            <article><span>Parity gap</span><strong>${escapeHtml(task.parity_gap)}%</strong></article>
            <article><span>Evidence gap</span><strong>${escapeHtml(task.evidence_gap)}%</strong></article>
            <article><span>Todos</span><strong>${escapeHtml(task.todos.filter((todo) => todo.done).length)}/${escapeHtml(task.todos.length)}</strong></article>
            <article><span>Validations</span><strong>${escapeHtml(task.validations.filter((item) => item.status === 'passing').length)}/${escapeHtml(Math.max(task.validation_commands.length, task.validations.length))}</strong></article>
          </div>
          <div class="parity-task-actions">
            <button type="button" class="admin-button admin-button--primary" data-parity-action="send-current-chat">${icon('copy')}<span>${escapeHtml(currentChatActionLabel())}</span></button>
            <button type="button" class="admin-button admin-button--secondary" data-parity-action="edit-task">Edit workflow</button>
            <button type="button" class="admin-button admin-button--secondary" data-parity-action="assess-task">Assess gaps</button>
            <button type="button" class="admin-button admin-button--secondary" data-parity-action="complete-task" ${task.gate.canComplete ? '' : 'disabled'}>Complete task</button>
          </div>
          ${renderAutopilot(task)}
          ${renderTodoList(task)}
          ${renderEvidence(task)}
          ${renderGate(task)}
        </section>
      `;
    }

    function renderGoalWorkspace() {
      const goal = selectedGoal();
      const task = selectedTask();
      if (!goal) return '';
      return `
        <section class="parity-goal-workspace">
          <header class="parity-goal-header">
            <div>
              <div class="parity-label-row">${badge(goal.priority, goal.priority.toLowerCase())}${badge(goal.status)}</div>
              <p class="admin-eyebrow">${escapeHtml(goal.capability_id || 'Local workflow')}</p>
              <h2>${escapeHtml(goal.title)}</h2>
              <p>${escapeHtml(goal.description || 'No goal description.')}</p>
            </div>
            <div class="parity-goal-actions">
              <button type="button" class="admin-button admin-button--primary" data-parity-action="send-current-chat">${icon('copy')}<span>${escapeHtml(currentChatActionLabel())}</span></button>
              <button type="button" class="admin-button admin-button--secondary" data-parity-action="edit-goal">Edit goal</button>
              <button type="button" class="admin-button admin-button--secondary" data-parity-action="create-task">New task</button>
              <button type="button" class="admin-button admin-button--secondary" data-parity-action="publish" ${goal.gate.canPublish ? '' : 'disabled'}>Publish assessment</button>
              <small class="parity-publish-state${goal.gate.canPublish ? ' is-ready' : ''}">
                ${escapeHtml(goal.gate.canPublish
                  ? 'All task and agent gates are clear.'
                  : goal.gate.failures[0] || 'Publication requirements remain.')}
              </small>
            </div>
          </header>
          <div class="parity-task-tabs" role="tablist" aria-label="Goal tasks">
            ${goal.tasks.map((entry) => `
              <span class="parity-task-tab-shell${entry.id === state.selectedTaskId ? ' is-active' : ''}">
                <button
                  type="button"
                  role="tab"
                  aria-selected="${entry.id === state.selectedTaskId ? 'true' : 'false'}"
                  class="${entry.id === state.selectedTaskId ? 'is-active' : ''}"
                  data-parity-action="select-task"
                  data-task-id="${escapeHtml(entry.id)}"
                >
                  <span>${escapeHtml(entry.title)}</span>
                  <b>${escapeHtml(entry.progress)}%</b>
                </button>
                <button
                  type="button"
                  class="parity-task-chat"
                  data-parity-action="send-task-to-chat"
                  data-task-id="${escapeHtml(entry.id)}"
                  aria-label="${escapeHtml(`Use ${entry.title} in current chat`)}"
                  title="Use this task in the current chat"
                >${icon('copy')}</button>
              </span>
            `).join('') || '<span class="parity-inline-empty">No tasks</span>'}
          </div>
          ${renderSelectedTask(task)}
        </section>
      `;
    }

    function renderAgents() {
      const agents = state.data.agents;
      const clients = state.data.clients || [];
      const handoffs = state.data.handoffs || [];
      const preflight = agenticPreflight();
      const goal = selectedGoal();
      const relevantEvents = state.data.events.filter((event) =>
        !goal || !event.goal_id || event.goal_id === goal.id);
      const relevantDecisions = (state.data.decisions || []).filter((decision) =>
        decision.status === 'pending' && (!goal || !decision.goal_id || decision.goal_id === goal.id));
      return `
        <aside class="parity-activity-rail">
          <section class="parity-rail-panel parity-connection-panel">
            <header>
              <div>
                <p class="admin-eyebrow">Agent link</p>
                <h3>Connections</h3>
              </div>
              ${badge(connectedMcpClients().length ? 'ready' : 'waiting', connectedMcpClients().length ? 'passing' : 'warning')}
            </header>
            <div class="parity-connection-list">
              <article>
                <i class="is-live" aria-hidden="true"></i>
                <div><strong>Local sidecar</strong><small>${escapeHtml(baseUrl)}</small></div>
                <span>online</span>
              </article>
              <article>
                <i class="${state.streamState === 'live' ? 'is-live' : 'is-warning'}" aria-hidden="true"></i>
                <div><strong>Realtime events</strong><small>${escapeHtml(streamLabel())}</small></div>
                <span>${escapeHtml(state.streamState)}</span>
              </article>
              <article>
                <i class="${preflight.ready ? 'is-live' : 'is-warning'}" aria-hidden="true"></i>
                <div><strong>Project MCP</strong><small>${escapeHtml(preflight.ready ? `${preflight.protocol?.toolCount || 0} tools verified` : preflight.problems?.[0] || 'Preflight pending')}</small></div>
                <span>${escapeHtml(preflight.checking ? 'checking' : preflight.ready ? 'ready' : 'blocked')}</span>
              </article>
              <article>
                <i class="${connectedMcpClients().length ? 'is-live' : 'is-muted'}" aria-hidden="true"></i>
                <div><strong>Codex runtime</strong><small>${escapeHtml(clients.find((client) => client.kind === 'mcp' && client.effective_status === 'connected')?.name || 'Starts after the task is sent')}</small></div>
                <span>${escapeHtml(connectedMcpClients().length ? 'connected' : 'idle')}</span>
              </article>
              <article>
                <i class="${hasCurrentChatIntegration() ? 'is-live' : 'is-warning'}" aria-hidden="true"></i>
                <div><strong>Current composer</strong><small>${escapeHtml(hasCurrentChatIntegration() ? 'Trusted host insertion hook' : 'Chrome-isolated clipboard fallback')}</small></div>
                <span>${escapeHtml(hasCurrentChatIntegration() ? 'direct' : 'copy')}</span>
              </article>
              <article>
                <i class="${handoffs.some((handoff) => handoff.effective_status === 'queued') ? 'is-warning' : 'is-muted'}" aria-hidden="true"></i>
                <div><strong>Handoff queue</strong><small>One-time exact task claims</small></div>
                <span>${escapeHtml(handoffs.filter((handoff) => handoff.effective_status === 'queued').length)}</span>
              </article>
            </div>
            <details class="parity-preflight-details">
              <summary><span>Technical connection details</span><b>${escapeHtml(preflight.checks?.length || 0)} checks</b></summary>
              <div class="parity-preflight-list">
                ${(preflight.checks || []).map((check) => `
                  <article class="is-${escapeHtml(check.status)}">
                    <i aria-hidden="true"></i>
                    <div><strong>${escapeHtml(check.label)}</strong><small>${escapeHtml(check.detail)}</small></div>
                  </article>
                `).join('')}
                <button type="button" class="admin-button admin-button--ghost admin-button--small" data-parity-action="check-connection" ${preflight.checking ? 'disabled' : ''}>
                  ${preflight.checking ? 'Checking…' : 'Run connection check'}
                </button>
              </div>
            </details>
          </section>
          <section class="parity-rail-panel parity-decision-panel">
            <header>
              <div>
                <p class="admin-eyebrow">Operator inbox</p>
                <h3>Decisions</h3>
              </div>
              ${badge(relevantDecisions.length ? `${relevantDecisions.length} pending` : 'clear', relevantDecisions.length ? 'warning' : 'passing')}
            </header>
            <div class="parity-decision-list">
              ${relevantDecisions.map((decision) => {
                const agent = agents.find((entry) => entry.id === decision.agent_id);
                return `
                  <article class="${decision.blocking ? 'is-blocking' : ''}">
                    <div class="parity-decision-title">
                      ${badge(decision.blocking ? 'blocking' : 'advisory', decision.blocking ? 'warning' : 'purple')}
                      <small>${escapeHtml(agent?.name || 'Agent')} · ${escapeHtml(formatRelativeTime(decision.created_at))}</small>
                    </div>
                    <strong>${escapeHtml(decision.question)}</strong>
                    ${decision.context ? `<p>${escapeHtml(decision.context)}</p>` : ''}
                    ${decision.options.length ? `
                      <div class="parity-decision-options">
                        ${decision.options.map((option) => `
                          <button
                            type="button"
                            class="admin-button admin-button--secondary admin-button--small${option === decision.recommended_option ? ' is-recommended' : ''}"
                            data-parity-action="answer-decision"
                            data-decision-id="${escapeHtml(decision.id)}"
                            data-response="${escapeHtml(option)}"
                          >${escapeHtml(option)}${option === decision.recommended_option ? ' · recommended' : ''}</button>
                        `).join('')}
                      </div>
                    ` : ''}
                    <button
                      type="button"
                      class="admin-button admin-button--ghost admin-button--small"
                      data-parity-action="answer-decision-custom"
                      data-decision-id="${escapeHtml(decision.id)}"
                    >Write response</button>
                  </article>
                `;
              }).join('') || '<div class="parity-inline-empty">No agent decisions are waiting.</div>'}
            </div>
          </section>
          <section class="parity-rail-panel">
            <header>
              <div>
                <p class="admin-eyebrow">Connected work</p>
                <h3>Agents</h3>
              </div>
              <span>${escapeHtml(agents.filter((agent) => !TERMINAL_AGENT_STATUSES.has(agent.status)).length)} active</span>
            </header>
            <div class="parity-agent-list">
              ${agents.slice(0, 16).map((agent) => {
                const decision = pendingDecisionForAgent(agent.id);
                const directive = pendingDirectiveForAgent(agent.id);
                const isTerminal = TERMINAL_AGENT_STATUSES.has(agent.status);
                return `
                <article class="parity-agent is-${escapeHtml(agent.status)}${agent.parent_agent_id ? ' is-child' : ''}${decision ? ' has-decision' : ''}">
                  <span class="parity-agent-mark">${escapeHtml((agent.name || 'A').slice(0, 1).toUpperCase())}</span>
                  <div>
                    <strong>${escapeHtml(agent.name)}</strong>
                    <span class="parity-agent-meta">
                      ${agent.parent_agent_id
                        ? `Subagent of ${escapeHtml(agents.find((entry) => entry.id === agent.parent_agent_id)?.name || agent.parent_agent_id)}`
                        : 'Primary agent'}
                      ${agent.client_id ? ' · runtime-owned' : ' · unowned'}
                    </span>
                    <small>${escapeHtml(agent.current_step || agent.last_message || agent.kind)}</small>
                    ${decision ? `<span class="parity-agent-alert">Waiting for decision</span>` : ''}
                    ${directive ? `<span class="parity-agent-alert is-directive">${escapeHtml(formatStatus(directive.kind))} pending</span>` : ''}
                    <time>${escapeHtml(formatDateTime(agent.updated_at))}</time>
                    ${isTerminal ? '' : `
                      <div class="parity-agent-controls">
                        ${agent.status === 'waiting' || agent.status === 'blocked'
                          ? `<button type="button" data-parity-action="agent-directive" data-agent-id="${escapeHtml(agent.id)}" data-kind="resume">Resume</button>`
                          : `<button type="button" data-parity-action="agent-directive" data-agent-id="${escapeHtml(agent.id)}" data-kind="pause">Pause</button>`}
                        <button type="button" data-parity-action="agent-instruction" data-agent-id="${escapeHtml(agent.id)}">Instruct</button>
                        <button type="button" class="is-danger" data-parity-action="agent-directive" data-agent-id="${escapeHtml(agent.id)}" data-kind="stop">Stop</button>
                      </div>
                    `}
                  </div>
                  ${badge(agent.status)}
                </article>
              `;
              }).join('') || '<div class="parity-inline-empty">Agents appear here after calling the project MCP tools.</div>'}
            </div>
          </section>
          <section class="parity-rail-panel">
            <header>
              <div>
                <p class="admin-eyebrow">Recent state</p>
                <h3>Activity</h3>
              </div>
            </header>
            <div class="parity-event-list">
              ${relevantEvents.slice(0, 24).map((event) => `
                <article>
                  <i aria-hidden="true"></i>
                  <div>
                    <strong>${escapeHtml(event.message)}</strong>
                    <small>${escapeHtml(formatStatus(event.type))}</small>
                  </div>
                  <time>${escapeHtml(formatDateTime(event.created_at))}</time>
                </article>
              `).join('') || '<div class="parity-inline-empty">No activity yet.</div>'}
            </div>
          </section>
        </aside>
      `;
    }

    function render() {
      if (!state.data) {
        container.innerHTML = '<section class="admin-panel admin-loading-panel">Loading local Parity Ops…</section>';
        return;
      }
      syncSelection();
      if (!state.data.goals.length) {
        renderEmpty();
        return;
      }
      container.innerHTML = `
        ${renderSummary()}
        <section class="parity-workspace">
          ${renderGoalRail()}
          ${renderGoalWorkspace()}
          ${renderAgents()}
        </section>
      `;
    }

    function renderUnavailable() {
      container.innerHTML = `
        <section class="parity-empty is-warning">
          <span aria-hidden="true">${icon('warning')}</span>
          <h2>Local Parity Ops is not running</h2>
          <p>Start the local stack with <code>npm run start:all</code>. This view never connects in online environments.</p>
        </section>
      `;
    }

    function ensureDialog() {
      let dialog = document.getElementById('parityOpsDialog');
      if (dialog) return dialog;
      dialog = document.createElement('dialog');
      dialog.id = 'parityOpsDialog';
      dialog.className = 'parity-dialog';
      dialog.innerHTML = `
        <form class="parity-dialog-shell" method="dialog">
          <header>
            <div>
              <p id="parityDialogEyebrow" class="admin-eyebrow">Parity Ops</p>
              <h2 id="parityDialogTitle">Action</h2>
              <p id="parityDialogDescription"></p>
            </div>
            <button type="button" class="admin-icon-button" data-parity-dialog-close aria-label="Close">${icon('close')}</button>
          </header>
          <div id="parityDialogBody" class="parity-dialog-body"></div>
          <footer>
            <span id="parityDialogStatus" role="status"></span>
            <button type="button" class="admin-button admin-button--ghost" data-parity-dialog-close>Cancel</button>
            <button id="parityDialogSubmit" type="submit" class="admin-button admin-button--primary">Save</button>
          </footer>
        </form>
      `;
      document.body.appendChild(dialog);
      dialog.querySelectorAll('[data-parity-dialog-close]').forEach((button) => {
        button.addEventListener('click', () => dialog.close());
      });
      dialog.querySelector('form').addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!state.dialogSubmit) return;
        const submit = dialog.querySelector('#parityDialogSubmit');
        const status = dialog.querySelector('#parityDialogStatus');
        submit.disabled = true;
        status.textContent = '';
        try {
          await state.dialogSubmit(serializeForm(event.currentTarget));
          dialog.close();
          await refresh();
        } catch (error) {
          status.textContent = error.message || 'Parity Ops action failed.';
        } finally {
          submit.disabled = false;
        }
      });
      return dialog;
    }

    function openDialog(config) {
      const dialog = ensureDialog();
      dialog.querySelector('#parityDialogEyebrow').textContent = config.eyebrow || 'Parity Ops';
      dialog.querySelector('#parityDialogTitle').textContent = config.title || 'Action';
      dialog.querySelector('#parityDialogDescription').textContent = config.description || '';
      dialog.querySelector('#parityDialogBody').innerHTML = config.body || '';
      dialog.querySelector('#parityDialogSubmit').textContent = config.submitLabel || 'Save';
      dialog.querySelector('#parityDialogStatus').textContent = '';
      state.dialogSubmit = config.onSubmit;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      window.setTimeout(() => dialog.querySelector('input, textarea, select')?.focus(), 0);
    }

    function capabilityOptions(selected = '') {
      return [
        { value: '', label: 'No maturity mapping' },
        ...state.data.capabilities.map((capability) => ({
          value: capability.id,
          label: `${capability.name} · ${formatStatus(capability.status)}`,
        })),
      ].map((entry) => ({
        ...entry,
        selected: entry.value === selected,
      }));
    }

    function openCreateGoal(goal = null) {
      openDialog({
        eyebrow: goal ? 'Goal settings' : 'New parity goal',
        title: goal ? 'Edit goal' : 'Create goal',
        description: 'A goal groups a parity outcome, tasks, evidence, and agent activity.',
        submitLabel: goal ? 'Update goal' : 'Create goal',
        body: `
          <div class="parity-form-grid">
            ${field('Title', 'title', goal?.title || '', { required: true })}
            ${field('Priority', 'priority', goal?.priority || 'P1', { required: true, options: ['P0', 'P1', 'P2', 'P3'] })}
            ${field('Maturity capability', 'capability_id', goal?.capability_id || '', { options: capabilityOptions(goal?.capability_id || '') })}
            ${field('Status', 'status', goal?.status || 'active', { options: ['active', 'paused', 'completed', 'cancelled'] })}
          </div>
          ${field('Description', 'description', goal?.description || '', { textarea: true, rows: 4 })}
          <div class="parity-form-grid">
            ${field('Live Figma target', 'target_url', goal?.target_url || '', { placeholder: 'Connected Figma tab or URL' })}
            ${field('Local target', 'local_url', goal?.local_url || 'http://127.0.0.1:8123/design/')}
          </div>
        `,
        onSubmit: async (values) => {
          const body = {
            ...values,
            capability_id: values.capability_id || null,
          };
          if (goal) await request(`/api/goals/${encodeURIComponent(goal.id)}`, { method: 'PATCH', body: JSON.stringify(body) });
          else {
            const created = await request('/api/goals', { method: 'POST', body: JSON.stringify(body) });
            state.selectedGoalId = created.id;
          }
        },
      });
    }

    function openComposeMission() {
      openDialog({
        eyebrow: 'Mission composer',
        title: 'Compose an executable mission',
        description: 'Create the outcome, first work contract, proof requirements, and checklist in one action.',
        submitLabel: 'Create mission',
        body: `
          <section class="parity-form-section">
            <header><span>01</span><div><strong>Mission outcome</strong><small>Define the result and accountable product area.</small></div></header>
            <div class="parity-form-grid">
              ${field('Mission outcome', 'goal_title', '', { required: true, placeholder: 'Reach exact selection parity' })}
              ${field('Priority', 'priority', 'P1', { required: true, options: ['P0', 'P1', 'P2', 'P3'] })}
              ${field('Maturity capability', 'capability_id', '', { options: capabilityOptions('') })}
              ${field('Owner', 'owner', '', { placeholder: 'Local engineering owner' })}
            </div>
            ${field('Mission context', 'goal_description', '', { textarea: true, rows: 3, required: true })}
          </section>
          <section class="parity-form-section">
            <header><span>02</span><div><strong>Reference surfaces</strong><small>Bind the live evidence and local implementation.</small></div></header>
            <div class="parity-form-grid">
              ${field('Live Figma target', 'target_url', '', { placeholder: 'Connected Figma tab or URL' })}
              ${field('Local target', 'local_url', 'http://127.0.0.1:8123/design/')}
            </div>
          </section>
          <section class="parity-form-section">
            <header><span>03</span><div><strong>First work contract</strong><small>Make the first task executable before launch.</small></div></header>
            ${field('First task', 'task_title', '', { required: true, placeholder: 'Audit and close the scoped drift' })}
            ${field('Task description', 'task_description', '', { textarea: true, rows: 3, required: true })}
            ${field('Acceptance criteria', 'acceptance', '', { textarea: true, rows: 4, required: true })}
          </section>
          <section class="parity-form-section">
            <header><span>04</span><div><strong>Proof contract</strong><small>Declare code ownership, checks, and the completion path.</small></div></header>
            ${field('Owner paths', 'owner_paths', '', { textarea: true, rows: 3, required: true, help: 'One repository path per line.' })}
            ${field('Validation commands', 'validation_commands', '', { textarea: true, rows: 3, help: 'One exact command per line.' })}
            ${field('Todo checklist', 'todos', 'Trace the active code owner and current behavior.\nCapture the live reference and local-before state.\nImplement the scoped change.\nCapture local-after evidence and run validation.\nAssess remaining gaps and complete the task.', { textarea: true, rows: 6, required: true })}
          </section>
        `,
        onSubmit: async (values) => {
          const created = await request('/api/missions', {
            method: 'POST',
            body: JSON.stringify({
              goal: {
                title: values.goal_title,
                description: values.goal_description,
                priority: values.priority,
                capability_id: values.capability_id || null,
                owner: values.owner,
                target_url: values.target_url,
                local_url: values.local_url,
              },
              task: {
                title: values.task_title,
                description: values.task_description,
                priority: values.priority,
                acceptance: values.acceptance,
                owner_paths: splitLines(values.owner_paths),
                validation_commands: splitLines(values.validation_commands),
                todos: splitLines(values.todos),
              },
            }),
          });
          state.selectedGoalId = created.goal.id;
          state.selectedTaskId = created.task.id;
        },
      });
    }

    function openAgentInstruction(agentId) {
      const agent = (state.data.agents || []).find((entry) => entry.id === agentId);
      if (!agent) return;
      openDialog({
        eyebrow: 'Agent control',
        title: `Instruct ${agent.name}`,
        description: 'The instruction is durable and appears in the agent inbox at its next safe checkpoint.',
        submitLabel: 'Queue instruction',
        body: field('Instruction', 'message', '', { textarea: true, rows: 5, required: true }),
        onSubmit: (values) => request(`/api/agents/${encodeURIComponent(agent.id)}/directives`, {
          method: 'POST',
          body: JSON.stringify({
            kind: 'instruction',
            message: values.message,
            actor: 'local admin',
          }),
        }),
      });
    }

    function openDecisionResponse(decisionId) {
      const decision = (state.data.decisions || []).find((entry) => entry.id === decisionId);
      if (!decision) return;
      openDialog({
        eyebrow: 'Operator decision',
        title: 'Answer the agent',
        description: decision.question,
        submitLabel: 'Send response',
        body: field('Response', 'response', decision.recommended_option || '', {
          textarea: true,
          rows: 5,
          required: true,
        }),
        onSubmit: (values) => request(`/api/decisions/${encodeURIComponent(decision.id)}/resolve`, {
          method: 'POST',
          body: JSON.stringify({
            response: values.response,
            actor: 'local admin',
          }),
        }),
      });
    }

    function openCreateTask(task = null) {
      const goal = selectedGoal();
      if (!goal) return;
      openDialog({
        eyebrow: task ? 'Task workflow' : goal.title,
        title: task ? 'Edit task workflow' : 'Create task',
        description: 'Define the proof and commands before implementation begins.',
        submitLabel: task ? 'Update task' : 'Create task',
        body: `
          <div class="parity-form-grid">
            ${field('Title', 'title', task?.title || '', { required: true })}
            ${field('Priority', 'priority', task?.priority || goal.priority, { options: ['P0', 'P1', 'P2', 'P3'], required: true })}
            ${task ? field('Status', 'status', task.status, { options: ['todo', 'in_progress', 'blocked', 'review', 'cancelled'] }) : ''}
            ${field('Assignee', 'assignee', task?.assignee || '', { placeholder: 'Agent or owner' })}
          </div>
          ${field('Description', 'description', task?.description || '', { textarea: true })}
          ${field('Acceptance criteria', 'acceptance', task?.acceptance || '', { textarea: true, rows: 5, required: true })}
          ${field('Owner paths', 'owner_paths', (task?.owner_paths || []).join('\n'), { textarea: true, rows: 4, required: true, help: 'One repository path per line.' })}
          ${field('Validation commands', 'validation_commands', (task?.validation_commands || []).join('\n'), { textarea: true, rows: 4, help: 'One exact command per line.' })}
          ${task ? field('Blocker', 'blocker', task.blocker || '', { textarea: true, rows: 2 }) : field('Todo checklist', 'todos', '', { textarea: true, rows: 6, required: true, help: 'One concrete step per line.' })}
        `,
        onSubmit: async (values) => {
          const body = {
            ...values,
            owner_paths: splitLines(values.owner_paths),
            validation_commands: splitLines(values.validation_commands),
          };
          delete body.todos;
          if (task) {
            await request(`/api/tasks/${encodeURIComponent(task.id)}`, { method: 'PATCH', body: JSON.stringify(body) });
          } else {
            const created = await request('/api/tasks', {
              method: 'POST',
              body: JSON.stringify({
                ...body,
                goal_id: goal.id,
                todos: splitLines(values.todos),
              }),
            });
            state.selectedTaskId = created.id;
          }
        },
      });
    }

    function openAddTodo() {
      const task = selectedTask();
      if (!task) return;
      openDialog({
        eyebrow: task.title,
        title: 'Add todo',
        description: 'Add one observable workflow step.',
        submitLabel: 'Add todo',
        body: field('Todo', 'text', '', { required: true }),
        onSubmit: (values) => request(`/api/tasks/${encodeURIComponent(task.id)}/todos`, {
          method: 'POST',
          body: JSON.stringify(values),
        }),
      });
    }

    function openAssessment() {
      const task = selectedTask();
      if (!task) return;
      openDialog({
        eyebrow: 'Evidence-backed assessment',
        title: 'Assess remaining gaps',
        description: 'Use zero only when the same-state live comparison and required evidence prove it.',
        submitLabel: 'Update assessment',
        body: `
          <div class="parity-form-grid">
            ${field('Parity gap %', 'parity_gap', task.parity_gap, { type: 'number', min: 0, max: 100, step: 0.1, required: true })}
            ${field('Evidence gap %', 'evidence_gap', task.evidence_gap, { type: 'number', min: 0, max: 100, step: 0.1, required: true })}
          </div>
          ${field('Result summary', 'result_summary', task.result_summary || '', { textarea: true, rows: 5, required: true })}
        `,
        onSubmit: (values) => request(`/api/tasks/${encodeURIComponent(task.id)}/assessment`, {
          method: 'POST',
          body: JSON.stringify({
            parity_gap: Number(values.parity_gap),
            evidence_gap: Number(values.evidence_gap),
            result_summary: values.result_summary,
          }),
        }),
      });
    }

    function openEvidence() {
      const task = selectedTask();
      if (!task) return;
      openDialog({
        eyebrow: task.title,
        title: 'Add evidence',
        description: 'Record the concrete artifact that supports the parity claim.',
        submitLabel: 'Record evidence',
        body: `
          ${field('Evidence kind', 'kind', 'local_after', {
            options: ['live_reference', 'local_before', 'local_after', 'owner_path', 'note'],
            required: true,
          })}
          ${field('Repository path', 'path', '', { placeholder: 'trash/figma-live-inspection/... or owner file' })}
          ${field('Notes', 'notes', '', { textarea: true, rows: 4 })}
        `,
        onSubmit: (values) => request(`/api/tasks/${encodeURIComponent(task.id)}/evidence`, {
          method: 'POST',
          body: JSON.stringify(values),
        }),
      });
    }

    function openValidation() {
      const task = selectedTask();
      if (!task) return;
      const defaultCommand = task.validation_commands.find((command) =>
        !task.validations.some((validation) => validation.command === command && validation.status === 'passing'))
        || task.validation_commands[0]
        || '';
      openDialog({
        eyebrow: task.title,
        title: 'Record validation',
        description: 'Record the exact command and its latest result.',
        submitLabel: 'Record result',
        body: `
          ${field('Command', 'command', defaultCommand, { required: true })}
          <div class="parity-form-grid">
            ${field('Status', 'status', 'passing', { options: ['passing', 'failing', 'blocked'], required: true })}
            ${field('Exit code', 'exit_code', '0', { type: 'number', step: 1 })}
          </div>
          ${field('Output excerpt', 'output_excerpt', '', { textarea: true, rows: 5 })}
        `,
        onSubmit: (values) => request(`/api/tasks/${encodeURIComponent(task.id)}/validations`, {
          method: 'POST',
          body: JSON.stringify({
            ...values,
            exit_code: values.exit_code === '' ? null : Number(values.exit_code),
          }),
        }),
      });
    }

    function openPublish() {
      const goal = selectedGoal();
      if (!goal || !goal.gate.canPublish) return;
      const capability = state.data.capabilities.find((entry) => entry.id === goal.capability_id);
      openDialog({
        eyebrow: 'Gated maturity publication',
        title: 'Publish audited assessment',
        description: 'This changes the checked-in maturity catalog and appends a generated publication record.',
        submitLabel: 'Publish assessment',
        body: `
          ${field('Capability status', 'status', capability?.status || 'partial', {
            options: ['operational', 'substantial', 'partial', 'shell', 'unavailable', 'unverified'],
            required: true,
          })}
          ${field('Audited summary', 'summary', capability?.summary || goal.description || '', { textarea: true, rows: 5, required: true })}
          ${field('Next milestone', 'next_milestone', capability?.nextMilestone || '', { textarea: true, rows: 4, required: true })}
          ${field('Actor', 'actor', 'local parity ops', { required: true })}
        `,
        onSubmit: (values) => request(`/api/goals/${encodeURIComponent(goal.id)}/publish`, {
          method: 'POST',
          body: JSON.stringify(values),
        }).then((result) => {
          if (!result.published) throw new Error(result.gate.failures.join('; '));
        }),
      });
    }

    async function handleAction(target) {
      const action = target.dataset.parityAction;
      if (action === 'refresh') return refresh();
      if (action === 'refresh-evidence') {
        target.disabled = true;
        target.textContent = 'Starting checks…';
        await request('/api/maturity/evidence/refresh', {
          method: 'POST',
          body: '{}',
        });
        return refresh();
      }
      if (action === 'check-connection') {
        state.data.preflight = {
          ...agenticPreflight(),
          checking: true,
        };
        render();
        state.data.preflight = await request('/api/preflight?refresh=1');
        render();
        return state.data.preflight;
      }
      if (action === 'send-current-chat') return sendSelectedToCurrentChat();
      if (action === 'send-goal-to-chat') {
        state.selectedGoalId = target.dataset.goalId || '';
        state.selectedTaskId = target.dataset.taskId || '';
        return sendSelectedToCurrentChat();
      }
      if (action === 'send-task-to-chat') {
        state.selectedTaskId = target.dataset.taskId || '';
        return sendSelectedToCurrentChat();
      }
      if (action === 'copy-current-chat-prompt') {
        return sendSelectedToCurrentChat();
      }
      if (action === 'launch-selected') return launchSelected();
      if (action === 'launch-goal') {
        state.selectedGoalId = target.dataset.goalId || '';
        state.selectedTaskId = target.dataset.taskId || '';
        render();
        return launchSelected();
      }
      if (action === 'reopen-codex') {
        if (state.launchState?.deepLink) openCodexDeepLink(state.launchState.deepLink);
        return undefined;
      }
      if (action === 'copy-launch-prompt') {
        if (!state.launchState?.prompt) return undefined;
        await copyText(state.launchState.prompt);
        state.launchState = {
          ...state.launchState,
          title: 'Prompt copied',
          message: 'Paste it into a new Codex task if the desktop deep link did not open.',
          tone: 'success',
        };
        render();
        return undefined;
      }
      if (action === 'cancel-handoff') {
        const task = selectedTask();
        const handoff = queuedHandoffForTask(task?.id);
        if (!handoff) return undefined;
        await request(`/api/handoffs/${encodeURIComponent(handoff.id)}/cancel`, {
          method: 'POST',
          body: '{}',
        });
        return refresh();
      }
      if (action === 'seed') {
        await request('/api/seed', { method: 'POST', body: '{}' });
        return refresh();
      }
      if (action === 'compose-mission') return openComposeMission();
      if (action === 'select-goal') {
        state.selectedGoalId = target.dataset.goalId || '';
        state.selectedTaskId = '';
        state.launchState = null;
        render();
        return undefined;
      }
      if (action === 'select-task') {
        state.selectedTaskId = target.dataset.taskId || '';
        state.launchState = null;
        render();
        return undefined;
      }
      if (action === 'create-goal') return openCreateGoal();
      if (action === 'edit-goal') return openCreateGoal(selectedGoal());
      if (action === 'create-task') return openCreateTask();
      if (action === 'edit-task') return openCreateTask(selectedTask());
      if (action === 'add-todo') return openAddTodo();
      if (action === 'assess-task') return openAssessment();
      if (action === 'add-evidence') return openEvidence();
      if (action === 'record-validation') return openValidation();
      if (action === 'publish') return openPublish();
      if (action === 'agent-instruction') return openAgentInstruction(target.dataset.agentId);
      if (action === 'agent-directive') {
        const kind = target.dataset.kind;
        const agentId = target.dataset.agentId;
        await request(`/api/agents/${encodeURIComponent(agentId)}/directives`, {
          method: 'POST',
          body: JSON.stringify({
            kind,
            actor: 'local admin',
          }),
        });
        return refresh();
      }
      if (action === 'answer-decision-custom') {
        return openDecisionResponse(target.dataset.decisionId);
      }
      if (action === 'answer-decision') {
        await request(`/api/decisions/${encodeURIComponent(target.dataset.decisionId)}/resolve`, {
          method: 'POST',
          body: JSON.stringify({
            response: target.dataset.response,
            actor: 'local admin',
          }),
        });
        return refresh();
      }
      if (action === 'complete-task') {
        const task = selectedTask();
        if (!task) return undefined;
        const result = await request(`/api/tasks/${encodeURIComponent(task.id)}/complete`, {
          method: 'POST',
          body: JSON.stringify({ result_summary: task.result_summary }),
        });
        if (!result.completed) throw new Error(result.gate.failures.join('; '));
        return refresh();
      }
      return undefined;
    }

    async function sendSelectedToCurrentChat() {
      const goal = selectedGoal();
      const task = selectedTask();
      if (!goal || !task) throw new Error('Select a goal with a task first.');
      const prompt = buildCurrentChatPrompt(goal, task);
      const integration = typeof window.PARITY_OPS_SEND_TO_CURRENT_CHAT === 'function'
        ? window.PARITY_OPS_SEND_TO_CURRENT_CHAT
        : null;
      let inserted = false;
      if (integration) {
        const result = await integration(prompt, {
          source: 'figma-viewer-parity-ops',
          goalId: goal.id,
          taskId: task.id,
        });
        inserted = result !== false;
      }
      if (!inserted) await copyText(prompt);
      const shortcut = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘V' : 'Ctrl+V';
      state.currentChatState = {
        title: inserted ? 'Inserted into this Codex chat' : 'Ready for this Codex chat',
        message: inserted
          ? 'Review the goal and task in the composer, then send when ready.'
          : `Chrome keeps webpages isolated from extension composers, so the exact prompt is copied. Focus this side-panel composer and press ${shortcut}.`,
        tone: 'success',
        inserted,
        prompt,
        goalId: goal.id,
        taskId: task.id,
      };
      state.launchState = null;
      render();
      return { prompt, inserted };
    }

    async function launchSelected() {
      const goal = selectedGoal();
      const task = selectedTask();
      const launch = launchStateForTask(task);
      if (!goal || !task) throw new Error('Select a goal with an active task first.');
      if (launch.disabled) throw new Error(launch.detail);
      if (launch.canReopen && state.launchState?.deepLink) {
        openCodexDeepLink(state.launchState.deepLink);
        return queuedHandoffForTask(task.id);
      }
      state.launchState = {
        title: 'Preparing Codex handoff…',
        message: `${goal.title} · ${task.title}`,
        tone: 'info',
        goalId: goal.id,
        taskId: task.id,
      };
      render();
      let handoff;
      try {
        handoff = requestSync('/api/handoffs', {
          method: 'POST',
          body: JSON.stringify({
            goal_id: goal.id,
            task_id: task.id,
            source: 'admin-autopilot',
          }),
        });
      } catch (error) {
        state.launchState = {
          title: 'Handoff was not queued',
          message: `${error.message || 'The local sidecar rejected the handoff.'} Return here and try again.`,
          tone: 'error',
          goalId: goal.id,
          taskId: task.id,
        };
        render();
        throw error;
      }
      openCodexDeepLink(handoff.deep_link);
      state.launchState = {
        title: 'Codex handoff opened',
        message: 'Press Send once in Codex. The task then claims this mission and starts reporting here.',
        tone: 'success',
        goalId: goal.id,
        taskId: task.id,
        handoffId: handoff.id,
        deepLink: handoff.deep_link,
        prompt: handoff.prompt,
      };
      request(`/api/handoffs/${encodeURIComponent(handoff.id)}/opened`, {
        method: 'POST',
        body: '{}',
      }).catch(() => {});
      await refresh();
      return handoff;
    }

    function reconcileLaunchState() {
      if (!state.launchState?.handoffId || !state.data) return;
      const handoff = (state.data.handoffs || []).find((entry) => entry.id === state.launchState.handoffId);
      if (!handoff) return;
      if (handoff.effective_status === 'claimed') {
        const agent = (state.data.agents || []).find((entry) => entry.id === handoff.agent_id);
        state.launchState = {
          ...state.launchState,
          title: 'Codex claimed this task',
          message: agent?.current_step || agent?.last_message || 'The agent is now reporting through Parity Ops.',
          tone: 'live',
          deepLink: null,
          prompt: null,
        };
      } else if (['cancelled', 'expired'].includes(handoff.effective_status)) {
        state.launchState = {
          ...state.launchState,
          title: `Handoff ${handoff.effective_status}`,
          message: 'Launch a fresh Codex link to create a new one-time claim token.',
          tone: 'warning',
          deepLink: null,
          prompt: null,
        };
      }
    }

    async function refresh() {
      if (state.loading) {
        state.refreshQueued = true;
        return state.data;
      }
      state.loading = true;
      try {
        state.data = await request('/api/dashboard');
        state.available = true;
        state.lastSyncAt = state.data.service?.updatedAt || new Date().toISOString();
        reconcileLaunchState();
        render();
        return state.data;
      } finally {
        state.loading = false;
        if (state.refreshQueued) {
          state.refreshQueued = false;
          scheduleRefresh();
        }
      }
    }

    function scheduleRefresh() {
      window.clearTimeout(state.refreshTimer);
      state.refreshTimer = window.setTimeout(() => {
        refresh().catch(() => {});
      }, 120);
    }

    function connectEvents() {
      if (window.PARITY_OPS_DISABLE_EVENTS || typeof EventSource !== 'function') {
        state.streamState = 'offline';
        render();
        return;
      }
      state.eventSource = new EventSource(`${baseUrl}/api/events`);
      state.eventSource.addEventListener('connected', () => {
        state.streamState = 'live';
        state.available = true;
        render();
      });
      state.eventSource.addEventListener('dashboard.updated', scheduleRefresh);
      state.eventSource.addEventListener('connection.updated', scheduleRefresh);
      state.eventSource.addEventListener('heartbeat', () => {
        state.streamState = 'live';
      });
      state.eventSource.addEventListener('error', () => {
        state.streamState = 'retrying';
        render();
      });
    }

    function connectFallbackRefresh() {
      window.clearInterval(state.fallbackTimer);
      state.fallbackTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible') refresh().catch(() => {});
      }, 5_000);
    }

    function bindEvents() {
      container.addEventListener('click', (event) => {
        const target = event.target.closest('[data-parity-action]');
        if (!target || target.matches('input[type="checkbox"]')) return;
        handleAction(target).catch((error) => {
          window.alert(error.message || 'Parity Ops action failed.');
        });
      });
      container.addEventListener('change', (event) => {
        const target = event.target;
        if (target.dataset.parityAction !== 'toggle-todo') return;
        request(`/api/todos/${encodeURIComponent(target.dataset.todoId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ done: target.checked }),
        }).then(refresh).catch((error) => {
          target.checked = !target.checked;
          window.alert(error.message || 'Todo update failed.');
        });
      });
    }

    async function start() {
      if (state.started) return state.available;
      state.started = true;
      if (!isLocalPage() || !(await probe())) {
        renderUnavailable();
        return false;
      }
      bindEvents();
      await refresh();
      connectEvents();
      connectFallbackRefresh();
      return true;
    }

    function stop() {
      window.clearTimeout(state.refreshTimer);
      window.clearInterval(state.fallbackTimer);
      if (state.eventSource) state.eventSource.close();
      state.eventSource = null;
      state.streamState = 'offline';
      state.started = false;
    }

    return {
      start,
      stop,
      refresh,
      launchSelected,
      sendSelectedToCurrentChat,
      currentChatActionLabel,
      probe,
      isAvailable: () => state.available,
    };
  }

  return { create };
});
