import fs from 'node:fs';
import path from 'node:path';

const PRIORITY_BY_SEVERITY = Object.freeze({
  critical: 'P0',
  high: 'P1',
  medium: 'P2',
  low: 'P3',
});

const MAX_TASK_TITLE_LENGTH = 280;

function cleanTaskTitle(value, fallback) {
  const text = String(value || '').trim() || fallback;
  if (text.length <= MAX_TASK_TITLE_LENGTH) return text;
  return `${text.slice(0, MAX_TASK_TITLE_LENGTH - 1).trimEnd()}…`;
}

function goalIdForCapability(capabilityId) {
  return `goal_maturity_${capabilityId}`;
}

function taskIdForCapability(capabilityId) {
  return `task_maturity_${capabilityId}`;
}

export function seedFromMaturityCatalog(store, options = {}) {
  const catalogPath = path.join(store.repoRoot, 'apps', 'admin_app', 'product-maturity.json');
  if (!fs.existsSync(catalogPath)) return { seeded: false, reason: 'catalog_missing' };
  const dashboard = store.getDashboard();
  if (dashboard.goals.length && !options.force) {
    return { seeded: false, reason: 'goals_exist', goals: dashboard.goals.length };
  }
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const created = [];
  for (const capability of catalog.capabilities || []) {
    const blockers = Array.isArray(capability.blockers) ? capability.blockers : [];
    const highestSeverity = blockers.reduce((current, blocker) => {
      const order = { critical: 4, high: 3, medium: 2, low: 1 };
      return (order[blocker.severity] || 0) > (order[current] || 0) ? blocker.severity : current;
    }, 'low');
    const goalId = goalIdForCapability(capability.id);
    const taskId = taskIdForCapability(capability.id);
    try {
      store.createGoal({
        id: goalId,
        title: capability.name,
        description: capability.summary || '',
        capabilityId: capability.id,
        priority: PRIORITY_BY_SEVERITY[highestSeverity] || 'P2',
        owner: 'local parity workflow',
        targetUrl: 'reuse the connected live Figma tab',
        localUrl: 'http://127.0.0.1:8123/design/',
      }, { writeReport: false });
    } catch (error) {
      if (!String(error.message).includes('UNIQUE constraint failed')) throw error;
    }
    try {
      store.createTask({
        id: taskId,
        goalId,
        title: cleanTaskTitle(capability.nextMilestone, `Close ${capability.name} parity gap`),
        description: blockers.map((blocker) => `${blocker.title}: ${blocker.detail}`).join('\n\n'),
        priority: PRIORITY_BY_SEVERITY[highestSeverity] || 'P2',
        acceptance: [
          'The active owner path is traced end to end.',
          'Live Figma and local staging are compared in the same state.',
          'The local implementation has zero known parity drift for this task.',
          'Required evidence paths exist and focused validation passes.',
        ].join('\n'),
        ownerPaths: (capability.evidence || []).map((entry) => entry.path).filter(Boolean),
        validationCommands: [],
        todos: [
          'Trace the active code owner and current behavior.',
          'Capture the live Figma reference state.',
          'Capture the local-before state.',
          'Implement and verify the parity change.',
          'Capture local-after evidence and run focused validation.',
        ],
      }, { writeReport: false });
    } catch (error) {
      if (!String(error.message).includes('UNIQUE constraint failed')) throw error;
    }
    created.push({ goalId, taskId, capabilityId: capability.id });
  }
  store.recordEvent({
    type: 'system.seeded',
    message: `Parity Ops seeded ${created.length} product-maturity goals from the checked-in catalog.`,
    payload: { created },
  });
  store.writeProgressReport();
  return { seeded: true, created };
}
