#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const repoRoot = process.cwd();
const specsRoot = path.join(repoRoot, 'docs', 'ai');
const indexedRoots = [
  specsRoot,
  path.join(repoRoot, 'docs', 'specs'),
  path.join(repoRoot, 'docs', 'architecture'),
  path.join(repoRoot, '.ai'),
];

function walkMarkdown(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return walkMarkdown(fullPath);
    return /\.md$/i.test(entry.name) && !fullPath.includes(`${path.sep}templates${path.sep}`) ? [fullPath] : [];
  }).sort();
}

function parseFrontmatter(content) {
  if (!content.startsWith('---')) return {};
  const end = content.indexOf('\n---', 3);
  if (end < 0) return {};
  const lines = content.slice(3, end).trim().split(/\r?\n/);
  const data = {};
  let currentKey = '';
  for (const line of lines) {
    const listMatch = line.match(/^\s+-\s+(.*)$/);
    if (listMatch && currentKey) {
      if (!Array.isArray(data[currentKey])) data[currentKey] = [];
      data[currentKey].push(listMatch[1].trim());
      continue;
    }
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    currentKey = match[1];
    data[currentKey] = match[2].trim() || [];
  }
  return data;
}

function firstHeading(content) {
  return content.match(/^#\s+(.+)$/m)?.[1]?.trim() || '';
}

function readSpecs() {
  return indexedRoots.flatMap((root) => walkMarkdown(root)).filter((filePath) => !filePath.includes(`${path.sep}templates${path.sep}`) && !/template\.md$/i.test(filePath)).map((filePath) => {
    const content = fs.readFileSync(filePath, 'utf8');
    const meta = parseFrontmatter(content);
    return {
      id: meta.id || path.basename(filePath, '.md'),
      type: meta.type || 'note',
      surface: meta.surface || '',
      status: meta.status || '',
      tags: Array.isArray(meta.tags) ? meta.tags : String(meta.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean),
      owners: Array.isArray(meta.owners) ? meta.owners : [],
      title: firstHeading(content),
      path: path.relative(repoRoot, filePath),
      content,
    };
  });
}

function publicSpec(spec) {
  return {
    id: spec.id,
    type: spec.type,
    status: spec.status,
    surface: spec.surface,
    tags: spec.tags,
    owners: spec.owners,
    title: spec.title,
    path: spec.path,
  };
}

function findSpec(idOrPath) {
  const token = String(idOrPath || '').trim();
  const specs = readSpecs();
  return specs.find((spec) => spec.id === token) ||
    specs.find((spec) => spec.path === token || spec.path.endsWith(token)) ||
    specs.find((spec) => spec.title.toLowerCase() === token.toLowerCase());
}

function searchSpecs(query) {
  const q = String(query || '').toLowerCase();
  return readSpecs().filter((spec) => [spec.id, spec.type, spec.surface, spec.status, spec.title, spec.path, ...spec.tags, ...spec.owners, spec.content].join('\n').toLowerCase().includes(q));
}

function checklist(spec) {
  return spec.content.split(/\r?\n/).filter((line) => /^\s*- \[[ xX]\]/.test(line));
}

function tableRows(content) {
  const rows = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) continue;
    if (/^\|\s*-+\s*\|/.test(trimmed)) continue;
    const cells = trimmed.slice(1, -1).split('|').map((cell) => cell.trim());
    if (cells.length < 6 || /^capability$/i.test(cells[0])) continue;
    rows.push(cells);
  }
  return rows;
}

function specGaps(priority = '') {
  const statusPattern = /(⚠️ Missing|◐ Partial|🧪 Needs Audit)/;
  return readSpecs().flatMap((spec) => tableRows(spec.content)
    .filter((cells) => statusPattern.test(cells[3] || ''))
    .filter((cells) => !priority || cells[4] === priority)
    .map((cells) => ({
      spec: spec.id,
      surface: spec.surface,
      capability: cells[0],
      figma: cells[1],
      ours: cells[2],
      status: cells[3],
      priority: cells[4],
      owner: cells[5],
      path: spec.path,
    }))).sort((a, b) => {
      const rank = { P0: 0, P1: 1, P2: 2, P3: 3 };
      return (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9) ||
        a.spec.localeCompare(b.spec) ||
        a.capability.localeCompare(b.capability);
    });
}

function findCapabilityRow(spec, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;
  const rows = tableRows(spec.content).map((cells) => ({
    capability: cells[0],
    figma: cells[1],
    ours: cells[2],
    status: cells[3],
    priority: cells[4],
    owner: cells[5],
  }));
  return rows.find((row) => row.capability.toLowerCase() === q) ||
    rows.find((row) => row.capability.toLowerCase().includes(q));
}

function normalizeList(value) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (Array.isArray(item)) return normalizeList(item);
      if (item === undefined || item === null) return [];
      const text = String(item).trim();
      return text ? [text] : [];
    });
  }
  if (value === undefined || value === null) return [];
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function compactUnique(values) {
  return Array.from(new Set(normalizeList(values)));
}

function acceptanceGates(spec) {
  const gates = [];
  const pattern = /```json\s+spec-acceptance\s*\r?\n([\s\S]*?)```/g;
  for (const match of spec.content.matchAll(pattern)) {
    let parsed;
    try {
      parsed = JSON.parse(match[1]);
    } catch (error) {
      throw new Error(`${spec.path}: invalid spec-acceptance JSON: ${error.message}`);
    }
    const entries = Array.isArray(parsed) ? parsed : Array.isArray(parsed.gates) ? parsed.gates : [];
    for (const entry of entries) {
      gates.push({
        id: String(entry.id || entry.title || '').trim(),
        title: String(entry.title || entry.id || '').trim(),
        capabilities: compactUnique(entry.capabilities || []),
        requiredLiveEvidence: compactUnique(entry.requiredLiveEvidence || entry.required_live_evidence || []),
        requiredLocalEvidence: compactUnique(entry.requiredLocalEvidence || entry.required_local_evidence || []),
        requiredCommands: compactUnique(entry.requiredCommands || entry.required_commands || []),
        requiredOwnerFiles: compactUnique(entry.requiredOwnerFiles || entry.required_owner_files || []),
        doneGates: compactUnique(entry.doneGates || entry.done_gates || []),
        probeTemplate: compactUnique(entry.probeTemplate || entry.probe_template || []),
        knownTraps: compactUnique(entry.knownTraps || entry.known_traps || []),
      });
    }
  }
  return gates.filter((gate) => gate.id || gate.title || gate.capabilities.length);
}

function textMatches(haystack, needle) {
  const h = String(haystack || '').toLowerCase();
  const n = String(needle || '').toLowerCase().trim();
  return Boolean(n && (h === n || h.includes(n) || n.includes(h)));
}

function matchingAcceptanceGates(spec, capabilityQuery = '') {
  const query = String(capabilityQuery || '').trim();
  const gates = acceptanceGates(spec);
  if (!query) return gates;
  const row = findCapabilityRow(spec, query);
  const terms = compactUnique([query, row?.capability]);
  return gates.filter((gate) => terms.some((term) =>
    textMatches(gate.id, term) ||
    textMatches(gate.title, term) ||
    gate.capabilities.some((capability) => textMatches(capability, term))
  ));
}

function evidenceDir() {
  return path.join(repoRoot, 'docs', 'ai', 'evidence');
}

function evidencePathForSpec(spec) {
  return path.join(evidenceDir(), `${spec.id}.jsonl`);
}

function readEvidenceRecords(spec) {
  const filePath = evidencePathForSpec(spec);
  if (!fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(`${path.relative(repoRoot, filePath)}:${index + 1}: invalid JSON: ${error.message}`);
      }
    });
}

function addEvidenceRecord(args) {
  const spec = findSpec(args.id);
  if (!spec) throw new Error(`Spec not found: ${args.id}`);
  const capability = String(args.capability || '').trim();
  if (!capability) throw new Error('Missing capability for spec_evidence_add.');
  const gate = matchingAcceptanceGates(spec, capability)[0] || null;
  const record = {
    date: new Date().toISOString(),
    spec: spec.id,
    capability,
    gate: gate?.id || '',
    live_paths: compactUnique(args.live_paths || args.live_path || []),
    local_paths: compactUnique(args.local_paths || args.local_path || []),
    commands: compactUnique(args.commands || []),
    owner_paths: compactUnique(args.owner_paths || args.owner_path || []),
    notes: String(args.notes || '').trim(),
  };
  fs.mkdirSync(evidenceDir(), { recursive: true });
  fs.appendFileSync(evidencePathForSpec(spec), `${JSON.stringify(record)}\n`);
  return { path: path.relative(repoRoot, evidencePathForSpec(spec)), record };
}

function cloneExactPrompt(args = {}) {
  const surface = String(args.surface || args.target || '').trim();
  if (!surface) throw new Error('Missing clone-exact surface/control/user-flow.');
  const figmaUrl = String(args.figma_url || args.figma || 'reuse the active logged-in Figma tab or ask only if unavailable');
  const localUrl = String(args.local_url || args.local || 'reuse the active local viewer tab or http://127.0.0.1:8123/design/');
  const scope = String(args.scope || 'UI + Behavior + Functions');
  const evidenceSlug = surface.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'clone-exact';
  return `Inside ${repoRoot}:

clone-exact: ${surface}

Figma reference:
- ${figmaUrl}

Local target:
- ${localUrl}

Scope:
- ${scope}

Read first:
1. docs/ai/parity/clone-exact-workflow.md
2. docs/ai/INDEX.md
3. .ai/workflows.md
4. .ai/audit-protocol.md
5. docs/specs/README.md
6. apps/viewer_app/SYSTEM_CONTEXT.md if this touches the viewer

Use the three-phase clone contract:
1. clone-exact-UI: geometry, spacing, typography, paint, icons/assets, and all visible states.
2. clone-exact-Behavior: click, pointer, drag, cursor, keyboard, focus, open/close, reset lifecycle, realtime preview, no blink/jump.
3. clone-exact-functions: data payload mutations, undo/redo, persistence/realtime sync, render owner, final committed output.

Required execution:
1. Use repo-explorer routing to classify the owner subsystem and likely files before broad scanning.
2. Use live-check/CDP to attach to live Figma and local viewer before patching.
3. Lock both sides to the same selected node/surface/state.
4. Run the Target Identity Gate: prove the exact live target pixels/state are visible and match the user request.
5. If the exact target is blocked by paywall, upgrade modal, permissions, mode, stale tab, or only adjacent UI is visible, stop and report blocked/skipped. Do not patch an approximation.
6. Do not clone or recreate an upgrade/paywall modal unless the modal itself is the explicit requested target; close it if safe, otherwise skip/report the blocked target.
7. Probe the real painted node first with elementFromPoint or targeted CDP hit testing.
8. Save live Figma evidence under trash/figma-live-inspection/${evidenceSlug}/.
9. Save local-before evidence under the same folder.
10. Write a Clone Contract before patching:
   - surface
   - figma_url
   - local_url
   - figma_state
   - local_state
   - selected_node_or_target
   - exact_target_visible
   - wrong_surfaces_rejected
   - clone_tracks: UI, Behavior, Functions
   - render_owner
   - owner_files
   - live_evidence
   - local_before_evidence
   - patch_plan
   - validation_commands
   - acceptance_gate
   - known_risks
11. Inspect only the smallest owner files after the Clone Contract exists and exact_target_visible is true.
12. Patch the smallest correct path.
13. After each meaningful change, run live-check/CDP on the touched local state before making the next change.
14. Save per-change evidence as trash/figma-live-inspection/${evidenceSlug}/local-after-step-N.json or .png.
15. If a per-change live-check fails, fix that step before making any new unrelated change.
16. Re-run final local CDP probes for every touched resting/hover/pressed/selected/open/editing/drag/reset state.
17. Save final local-after evidence under trash/figma-live-inspection/${evidenceSlug}/.
18. If a matching spec exists, run acceptance/evidence-add/done-check. If no gate exists, add a clone-exact spec or explicitly report the missing gate before saying done.

Autonomous loop:
- Do not explain each step to the user.
- For each state: watch Figma, watch local app, find mismatch, patch, run live-check, repeat until matched.
- State order: resting, selected/active, hover, pressed/dragging, open/editing if relevant, close/reset, zoom/pan/scroll, final committed output.
- Move to the next state only after the current state matches.
- Ask the user only if the exact target is blocked, scope is ambiguous, or a destructive/large architectural change is needed.

Hard rules:
- Do not patch from screenshots or memory when live CDP is available.
- Do not patch from paywall/upgrade/settings/docs/adjacent CSS when the requested live canvas/control target is not visible.
- Do not clone upgrade/paywall modals unless explicitly requested; skip/report them as blockers.
- Do not copy nearby local patterns until live Figma proves the same UI/behavior/function model.
- Do not alter a label itself if Figma uses a separate badge/chrome element.
- Do not stop after static CSS if behavior or function parity differs.
- Do not ask me for screenshots unless Figma/local CDP is blocked.
- Do not say done without local-after evidence and validation.
- Do not batch multiple UI/behavior/function patches without live-checking each changed state.

Final response must include:
- cloned surface
- owner files changed
- live evidence path
- local-after evidence path
- validation commands run
- remaining drift or nested scope not completed`;
}

function fileExistsFromRepo(relativePath) {
  return fs.existsSync(path.join(repoRoot, relativePath.replace(/^`|`$/g, '')));
}

function commandRecorded(records, command) {
  const expected = String(command || '').trim();
  return records.some((record) => normalizeList(record.commands).some((actual) => {
    const normalizedActual = String(actual || '').trim();
    return normalizedActual === expected || normalizedActual.includes(expected) || expected.includes(normalizedActual);
  }));
}

function doneCheck(id, capability) {
  const spec = findSpec(id);
  if (!spec) throw new Error(`Spec not found: ${id}`);
  const gates = matchingAcceptanceGates(spec, capability);
  const records = readEvidenceRecords(spec);
  const results = [];
  if (!gates.length) {
    results.push({
      gate: '',
      title: '',
      ok: false,
      records: 0,
      failures: [`No acceptance gate found for ${spec.id}${capability ? ` / ${capability}` : ''}. Add one before marking this done.`],
    });
  }
  for (const gate of gates) {
    const gateRecords = records.filter((record) =>
      record.gate === gate.id ||
      gate.capabilities.some((capabilityName) => textMatches(record.capability, capabilityName)) ||
      textMatches(record.capability, capability)
    );
    const livePaths = new Set(gateRecords.flatMap((record) => normalizeList(record.live_paths)));
    const localPaths = new Set(gateRecords.flatMap((record) => normalizeList(record.local_paths)));
    const ownerPaths = new Set(gateRecords.flatMap((record) => normalizeList(record.owner_paths)));
    const failures = [];
    if (!gateRecords.length) failures.push('No evidence-add record found for this gate.');
    for (const evidencePath of gate.requiredLiveEvidence) {
      if (!livePaths.has(evidencePath)) failures.push(`Missing evidence record for live path: ${evidencePath}`);
      if (!fileExistsFromRepo(evidencePath)) failures.push(`Live evidence file does not exist: ${evidencePath}`);
    }
    for (const evidencePath of gate.requiredLocalEvidence) {
      if (!localPaths.has(evidencePath)) failures.push(`Missing evidence record for local path: ${evidencePath}`);
      if (!fileExistsFromRepo(evidencePath)) failures.push(`Local evidence file does not exist: ${evidencePath}`);
    }
    for (const command of gate.requiredCommands) {
      if (!commandRecorded(gateRecords, command)) failures.push(`Required validation command not recorded: ${command}`);
    }
    for (const ownerPath of gate.requiredOwnerFiles) {
      if (!ownerPaths.has(ownerPath)) failures.push(`Changed/checked owner path not recorded: ${ownerPath}`);
      if (!fileExistsFromRepo(ownerPath)) failures.push(`Owner path does not exist: ${ownerPath}`);
    }
    results.push({
      gate: gate.id,
      title: gate.title,
      ok: failures.length === 0,
      records: gateRecords.length,
      failures,
    });
  }
  return { spec: spec.id, capability, ok: results.every((result) => result.ok), results };
}

function ownerListForPrompt(spec, row) {
  const owners = new Set();
  if (row?.owner && row.owner !== '-') {
    for (const token of row.owner.split(',')) {
      const clean = token.trim().replace(/^`|`$/g, '');
      if (clean) owners.add(clean);
    }
  }
  for (const owner of spec.owners || []) {
    if (owners.size >= 8) break;
    owners.add(String(owner).replace(/^`|`$/g, ''));
  }
  return Array.from(owners);
}

function parityPrompt(spec, row, capabilityQuery) {
  const capability = row?.capability || capabilityQuery;
  const ownerList = ownerListForPrompt(spec, row);
  const gates = matchingAcceptanceGates(spec, capability);
  const acceptanceSummary = gates.length ? `
Acceptance gate(s) that must pass before final:
${gates.map((gate) => `- ${gate.title || gate.id}: ${gate.doneGates.slice(0, 6).join('; ')}`).join('\n')}

Before patching, inspect the gate:
   node scripts/ai-specs.mjs acceptance ${spec.id} "${capability}"

Before final, record evidence and run:
   node scripts/ai-specs.mjs done-check ${spec.id} "${capability}"

If done-check fails, do not say the task is done.` : `
No structured acceptance gate was found for this capability. Add one to ${spec.path} before marking a Figma parity task complete.`;
  return `Inside ${repoRoot}:

Use the repo spec system and live-first Figma parity workflow.

Read first:
1. docs/specs/README.md
2. ${spec.path}
3. .ai/workflows.md
4. .ai/audit-protocol.md
5. apps/viewer_app/SYSTEM_CONTEXT.md if this is viewer work

Task:
Implement or fix this capability exactly like live Figma:
- Spec: ${spec.id}
- Surface: ${spec.surface || spec.title}
- Capability: ${capability}
${row ? `- Current row: Figma=${row.figma}, Ours=${row.ours}, Status=${row.status}, Priority=${row.priority}` : ''}

${acceptanceSummary}

Hard rule:
Do not implement from local assumptions first. If this is visual or behavioral parity, attach to the live Figma tab and local viewer through CDP before changing code. If CDP/live Figma is not available, stop and report that parity cannot be proven instead of implementing a generic approximation.

Before patching, produce a behavior contract with:
- exact Figma file/page/node and local document/node
- current selected/open/hover/drag state
- geometry and row/control sizes
- hit targets and cursor
- pointer/keyboard model
- hover/pressed/drag/drop visuals
- data payload invariants
- side effects and reset lifecycle
- evidence paths under trash/figma-live-inspection/

Only after the behavior contract:
1. Inspect the owner files listed below.
2. Patch the smallest code path that matches live Figma.
3. Preserve unrelated behavior and fallback paths.
4. Validate with syntax/tests plus a local live probe.
5. Update ${spec.path} status/changelog and rerun:
   node scripts/ai-specs.mjs validate
   node scripts/ai-specs.mjs gaps --priority P0

Owner hints, not source of truth:
${ownerList.map((owner) => `- ${owner}`).join('\n') || '- No owner file listed yet'}

Important warning:
Owner hints can be misleading. Live Figma behavior beats local patterns. Do not reuse a nearby local interaction model unless the Figma probe proves it matches.`;
}

function promptForCapability(id, capability) {
  const spec = findSpec(id);
  if (!spec) throw new Error(`Spec not found: ${id}`);
  return parityPrompt(spec, findCapabilityRow(spec, capability), capability).trimEnd();
}

const tools = [
  {
    name: 'list_specs',
    description: 'List AI playbook specs with metadata.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'find_specs',
    description: 'Search AI playbook specs by text, tag, owner, or surface.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
  },
  {
    name: 'read_spec',
    description: 'Read one AI playbook spec by id or path.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'spec_checklist',
    description: 'Return checklist items for one AI playbook spec.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'spec_gaps',
    description: 'Return missing, partial, and needs-audit capability rows across indexed specs.',
    inputSchema: { type: 'object', properties: { priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] } }, additionalProperties: false },
  },
  {
    name: 'spec_prompt',
    description: 'Generate a live-first parity prompt for a spec capability.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, capability: { type: 'string' } }, required: ['id', 'capability'], additionalProperties: false },
  },
  {
    name: 'spec_acceptance',
    description: 'Return exact pass/fail acceptance gates for a spec capability.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, capability: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'spec_evidence_add',
    description: 'Record live/local evidence paths, validation commands, and owner paths for a spec capability.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        capability: { type: 'string' },
        live_paths: { type: 'array', items: { type: 'string' } },
        local_paths: { type: 'array', items: { type: 'string' } },
        commands: { type: 'array', items: { type: 'string' } },
        owner_paths: { type: 'array', items: { type: 'string' } },
        notes: { type: 'string' },
      },
      required: ['id', 'capability'],
      additionalProperties: false,
    },
  },
  {
    name: 'spec_done_check',
    description: 'Fail if required acceptance evidence/checks are missing for a spec capability.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, capability: { type: 'string' } }, required: ['id', 'capability'], additionalProperties: false },
  },
  {
    name: 'clone_exact_prompt',
    description: 'Generate a strict clone-exact prompt for cloning a Figma surface into the local app with UI, behavior, and function parity.',
    inputSchema: {
      type: 'object',
      properties: {
        surface: { type: 'string' },
        figma_url: { type: 'string' },
        local_url: { type: 'string' },
        scope: { type: 'string' },
      },
      required: ['surface'],
      additionalProperties: false,
    },
  },
];

function textResult(value) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] };
}

function handleTool(name, args = {}) {
  if (name === 'list_specs') return textResult(readSpecs().map(publicSpec));
  if (name === 'find_specs') return textResult(searchSpecs(args.query).map(publicSpec));
  if (name === 'read_spec') {
    const spec = findSpec(args.id);
    if (!spec) throw new Error(`Spec not found: ${args.id}`);
    return textResult(spec.content.trimEnd());
  }
  if (name === 'spec_checklist') {
    const spec = findSpec(args.id);
    if (!spec) throw new Error(`Spec not found: ${args.id}`);
    return textResult(checklist(spec));
  }
  if (name === 'spec_gaps') return textResult(specGaps(args.priority || ''));
  if (name === 'spec_prompt') return textResult(promptForCapability(args.id, args.capability));
  if (name === 'spec_acceptance') {
    const spec = findSpec(args.id);
    if (!spec) throw new Error(`Spec not found: ${args.id}`);
    return textResult(matchingAcceptanceGates(spec, args.capability || ''));
  }
  if (name === 'spec_evidence_add') return textResult(addEvidenceRecord(args));
  if (name === 'spec_done_check') return textResult(doneCheck(args.id, args.capability));
  if (name === 'clone_exact_prompt') return textResult(cloneExactPrompt(args));
  throw new Error(`Unknown tool: ${name}`);
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let request;
  try {
    request = JSON.parse(line);
  } catch (error) {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: error.message } });
    return;
  }
  const id = request.id;
  try {
    if (request.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'figma-viewer-ai-specs', version: '0.1.0' },
        },
      });
      return;
    }
    if (request.method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools } });
      return;
    }
    if (request.method === 'tools/call') {
      const result = handleTool(request.params?.name, request.params?.arguments || {});
      send({ jsonrpc: '2.0', id, result });
      return;
    }
    if (request.method === 'notifications/initialized') {
      return;
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${request.method}` } });
  } catch (error) {
    send({ jsonrpc: '2.0', id, error: { code: -32000, message: error.message } });
  }
});
