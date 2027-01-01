#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();
const specsRoot = path.join(repoRoot, 'docs', 'ai');
const indexedRoots = [
  specsRoot,
  path.join(repoRoot, 'docs', 'specs'),
  path.join(repoRoot, 'docs', 'architecture'),
  path.join(repoRoot, '.ai'),
];
const indexPath = path.join(specsRoot, 'INDEX.md');
const templates = {
  spec: path.join(specsRoot, 'templates', 'feature-spec-template.md'),
  parity: path.join(specsRoot, 'templates', 'parity-spec-template.md'),
  bug: path.join(specsRoot, 'templates', 'bug-spec-template.md'),
  probe: path.join(specsRoot, 'templates', 'probe-spec-template.md'),
  cloneExact: path.join(specsRoot, 'templates', 'clone-exact-template.md'),
};

function usage() {
  console.log(`AI spec helper

Usage:
  node scripts/ai-specs.mjs list [--json]
  node scripts/ai-specs.mjs find <query> [--json]
  node scripts/ai-specs.mjs show <id-or-path>
  node scripts/ai-specs.mjs checklist <id-or-path>
  node scripts/ai-specs.mjs new <spec|implementation|parity|bug|probe|decision|clone-exact> <slug>
  node scripts/ai-specs.mjs coverage [--json]
  node scripts/ai-specs.mjs gaps [--json] [--priority P0|P1|P2|P3]
  node scripts/ai-specs.mjs acceptance <id-or-path> [capability-query] [--json]
  node scripts/ai-specs.mjs evidence-add <id-or-path> <capability-query> --live <path> --local <path> --commands <command> --owners <path> [--notes <text>]
  node scripts/ai-specs.mjs done-check <id-or-path> <capability-query> [--json]
  node scripts/ai-specs.mjs prompt <id-or-path> <capability-query>
  node scripts/ai-specs.mjs clone-exact <surface/control/user-flow> [--figma <url>] [--local <url>] [--scope "UI + Behavior + Functions"]
  node scripts/ai-specs.mjs validate
`);
}

function walkMarkdown(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkMarkdown(fullPath));
    } else if (/\.md$/i.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files.sort();
}

function parseFrontmatter(content) {
  if (!content.startsWith('---')) return {};
  const end = content.indexOf('\n---', 3);
  if (end < 0) return {};
  const raw = content.slice(3, end).trim().split(/\r?\n/);
  const data = {};
  let currentKey = '';
  for (const line of raw) {
    const listMatch = line.match(/^\s+-\s+(.*)$/);
    if (listMatch && currentKey) {
      if (!Array.isArray(data[currentKey])) data[currentKey] = [];
      data[currentKey].push(listMatch[1].trim());
      continue;
    }
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    currentKey = match[1];
    const value = match[2].trim();
    data[currentKey] = value ? value : [];
  }
  return data;
}

function firstHeading(content) {
  const match = content.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : '';
}

function readSpecs() {
  return indexedRoots.flatMap((root) => walkMarkdown(root))
    .filter((filePath) => !filePath.includes(`${path.sep}templates${path.sep}`) && !/template\.md$/i.test(filePath))
    .map((filePath) => {
      const content = fs.readFileSync(filePath, 'utf8');
      const meta = parseFrontmatter(content);
      const relativePath = path.relative(repoRoot, filePath);
      return {
        id: meta.id || path.basename(filePath, '.md'),
        type: meta.type || 'note',
        surface: meta.surface || '',
        status: meta.status || '',
        tags: Array.isArray(meta.tags) ? meta.tags : String(meta.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean),
        owners: Array.isArray(meta.owners) ? meta.owners : [],
        title: firstHeading(content),
        path: relativePath,
        content,
      };
    });
}

function findSpec(token) {
  const normalized = String(token || '').trim();
  const specs = readSpecs();
  return specs.find((spec) => spec.id === normalized) ||
    specs.find((spec) => spec.path === normalized || spec.path.endsWith(normalized)) ||
    specs.find((spec) => spec.title.toLowerCase() === normalized.toLowerCase());
}

function listSpecs(specs, asJson = false) {
  const rows = specs.map((spec) => ({
    id: spec.id,
    type: spec.type,
    status: spec.status,
    surface: spec.surface,
    tags: spec.tags.join(', '),
    path: spec.path,
  }));
  if (asJson) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }
  const widths = {
    id: Math.max(2, ...rows.map((row) => row.id.length)),
    type: Math.max(4, ...rows.map((row) => row.type.length)),
    status: Math.max(6, ...rows.map((row) => row.status.length)),
  };
  for (const row of rows) {
    console.log(`${row.id.padEnd(widths.id)}  ${row.type.padEnd(widths.type)}  ${row.status.padEnd(widths.status)}  ${row.surface}  ${row.path}`);
  }
}

function searchSpecs(query) {
  const q = String(query || '').toLowerCase();
  return readSpecs().filter((spec) => {
    const haystack = [spec.id, spec.type, spec.surface, spec.status, spec.title, spec.path, ...spec.tags, ...spec.owners, spec.content]
      .join('\n')
      .toLowerCase();
    return haystack.includes(q);
  });
}

function printChecklist(spec) {
  const lines = spec.content.split(/\r?\n/);
  const checklist = lines.filter((line) => /^\s*- \[[ xX]\]/.test(line));
  if (!checklist.length) {
    console.error(`No checklist found in ${spec.path}`);
    process.exitCode = 1;
    return;
  }
  console.log(`# ${spec.id} checklist\n`);
  console.log(checklist.join('\n'));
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

function specGapRows(specs, priorityFilter = '') {
  const statusPattern = /(⚠️ Missing|◐ Partial|🧪 Needs Audit)/;
  return specs.flatMap((spec) => tableRows(spec.content)
    .filter((cells) => statusPattern.test(cells[3] || ''))
    .filter((cells) => !priorityFilter || cells[4] === priorityFilter)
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
    })));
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

function printAcceptance(idOrPath, capabilityQuery, asJson = false) {
  const spec = findSpec(idOrPath);
  if (!spec) {
    console.error(`Spec not found: ${idOrPath || ''}`);
    process.exit(1);
  }
  const gates = matchingAcceptanceGates(spec, capabilityQuery);
  if (asJson) {
    console.log(JSON.stringify(gates, null, 2));
    return;
  }
  if (!gates.length) {
    console.log(`No acceptance gate found for ${spec.id}${capabilityQuery ? ` / ${capabilityQuery}` : ''}.`);
    process.exitCode = 1;
    return;
  }
  for (const gate of gates) {
    console.log(`# ${gate.title || gate.id}`);
    if (gate.capabilities.length) {
      console.log('\nCapabilities:');
      for (const capability of gate.capabilities) console.log(`- ${capability}`);
    }
    if (gate.doneGates.length) {
      console.log('\nDone gates:');
      for (const item of gate.doneGates) console.log(`- ${item}`);
    }
    if (gate.probeTemplate.length) {
      console.log('\nProbe template:');
      for (const item of gate.probeTemplate) console.log(`- ${item}`);
    }
    if (gate.requiredLiveEvidence.length) {
      console.log('\nRequired live evidence:');
      for (const item of gate.requiredLiveEvidence) console.log(`- ${item}`);
    }
    if (gate.requiredLocalEvidence.length) {
      console.log('\nRequired local evidence:');
      for (const item of gate.requiredLocalEvidence) console.log(`- ${item}`);
    }
    if (gate.requiredCommands.length) {
      console.log('\nRequired commands:');
      for (const item of gate.requiredCommands) console.log(`- ${item}`);
    }
    if (gate.requiredOwnerFiles.length) {
      console.log('\nRequired owner paths:');
      for (const item of gate.requiredOwnerFiles) console.log(`- ${item}`);
    }
    if (gate.knownTraps.length) {
      console.log('\nKnown traps:');
      for (const item of gate.knownTraps) console.log(`- ${item}`);
    }
    console.log('');
  }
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

function splitPositionalsAndFlags(args) {
  const firstFlag = args.findIndex((arg) => String(arg).startsWith('--'));
  if (firstFlag < 0) return { positionals: args, flags: [] };
  return { positionals: args.slice(0, firstFlag), flags: args.slice(firstFlag) };
}

function flagValues(args, names) {
  const wanted = new Set(Array.isArray(names) ? names : [names]);
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (!wanted.has(args[index])) continue;
    const value = args[index + 1];
    if (value === undefined || String(value).startsWith('--')) continue;
    values.push(...normalizeList(value));
    index += 1;
  }
  return values;
}

function flagValue(args, names, fallback = '') {
  return flagValues(args, names)[0] || fallback;
}

function addEvidenceRecord(args) {
  const { positionals, flags } = splitPositionalsAndFlags(args);
  const spec = findSpec(positionals[0]);
  if (!spec) {
    console.error(`Spec not found: ${positionals[0] || ''}`);
    process.exit(1);
  }
  const capability = positionals.slice(1).join(' ').trim();
  if (!capability) {
    console.error('Missing capability query for evidence-add.');
    process.exit(1);
  }
  const gate = matchingAcceptanceGates(spec, capability)[0] || null;
  const record = {
    date: new Date().toISOString(),
    spec: spec.id,
    capability,
    gate: gate?.id || '',
    live_paths: compactUnique(flagValues(flags, ['--live', '--live-path', '--live-paths'])),
    local_paths: compactUnique(flagValues(flags, ['--local', '--local-path', '--local-paths'])),
    commands: compactUnique(flagValues(flags, ['--commands', '--command', '--cmd'])),
    owner_paths: compactUnique(flagValues(flags, ['--owners', '--owner', '--owner-paths'])),
    notes: flagValues(flags, ['--notes', '--note']).join(' ').trim(),
  };
  fs.mkdirSync(evidenceDir(), { recursive: true });
  fs.appendFileSync(evidencePathForSpec(spec), `${JSON.stringify(record)}\n`);
  console.log(path.relative(repoRoot, evidencePathForSpec(spec)));
}

function cloneExactPrompt(args) {
  const { positionals, flags } = splitPositionalsAndFlags(args);
  const surface = positionals.join(' ').trim();
  if (!surface) {
    console.error('Missing clone-exact surface/control/user-flow.');
    process.exit(1);
  }
  const figmaUrl = flagValue(flags, ['--figma', '--figma-url'], 'reuse the active logged-in Figma tab or ask only if unavailable');
  const localUrl = flagValue(flags, ['--local', '--local-url'], 'reuse the active local viewer tab or http://127.0.0.1:8123/design/');
  const scope = flagValue(flags, ['--scope'], 'UI + Behavior + Functions');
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

function doneCheck(idOrPath, capabilityQuery, asJson = false) {
  const spec = findSpec(idOrPath);
  if (!spec) {
    console.error(`Spec not found: ${idOrPath || ''}`);
    process.exit(1);
  }
  const gates = matchingAcceptanceGates(spec, capabilityQuery);
  const records = readEvidenceRecords(spec);
  const results = [];
  if (!gates.length) {
    results.push({
      gate: '',
      title: '',
      ok: false,
      records: 0,
      failures: [`No acceptance gate found for ${spec.id}${capabilityQuery ? ` / ${capabilityQuery}` : ''}. Add one before marking this done.`],
    });
  }
  for (const gate of gates) {
    const gateRecords = records.filter((record) =>
      record.gate === gate.id ||
      gate.capabilities.some((capability) => textMatches(record.capability, capability)) ||
      textMatches(record.capability, capabilityQuery)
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
  const ok = results.every((result) => result.ok);
  const payload = { spec: spec.id, capability: capabilityQuery, ok, results };
  if (asJson) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${spec.id}${capabilityQuery ? ` / ${capabilityQuery}` : ''}`);
    for (const result of results) {
      console.log(`\n# ${result.title || result.gate || 'Acceptance gate'}`);
      console.log(`records: ${result.records || 0}`);
      if (!result.failures.length) {
        console.log('- ok');
      } else {
        for (const failure of result.failures) console.log(`- ${failure}`);
      }
    }
  }
  if (!ok) process.exitCode = 1;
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

function printPrompt(idOrPath, capabilityQuery) {
  const spec = findSpec(idOrPath);
  if (!spec) {
    console.error(`Spec not found: ${idOrPath || ''}`);
    process.exit(1);
  }
  const row = findCapabilityRow(spec, capabilityQuery);
  console.log(parityPrompt(spec, row, capabilityQuery).trimEnd());
}

function printGaps(asJson = false, priorityFilter = '') {
  const rows = specGapRows(readSpecs(), priorityFilter)
    .sort((a, b) => {
      const rank = { P0: 0, P1: 1, P2: 2, P3: 3 };
      return (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9) ||
        a.spec.localeCompare(b.spec) ||
        a.capability.localeCompare(b.capability);
    });
  if (asJson) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }
  for (const row of rows) {
    console.log(`${row.priority.padEnd(2)}  ${row.status.padEnd(14)}  ${row.spec.padEnd(34)}  ${row.capability}  ${row.path}`);
  }
}

function validateSpecs() {
  const specs = readSpecs();
  const ids = new Map();
  const errors = [];
  for (const spec of specs) {
    if (!spec.id) errors.push(`${spec.path}: missing id`);
    if (!spec.type) errors.push(`${spec.path}: missing type`);
    if (!spec.title) errors.push(`${spec.path}: missing h1 title`);
    if (ids.has(spec.id)) errors.push(`${spec.path}: duplicate id ${spec.id} also in ${ids.get(spec.id)}`);
    ids.set(spec.id, spec.path);
    for (const owner of spec.owners) {
      const ownerPath = path.join(repoRoot, owner.replace(/`/g, ''));
      if (!owner.includes('*') && !fs.existsSync(ownerPath)) {
        errors.push(`${spec.path}: owner does not exist: ${owner}`);
      }
    }
  }
  if (!fs.existsSync(indexPath)) errors.push('docs/ai/INDEX.md missing');
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  console.log(`Validated ${specs.length} specs.`);
}

function titleFromSlug(slug) {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
    .join(' ');
}


function coverageReport(asJson = false) {
  const specs = readSpecs().filter((spec) => ['feature-spec', 'spec', 'implementation'].includes(spec.type));
  const rows = specs.map((spec) => {
    const missing = (spec.content.match(/⚠️ Missing/g) || []).length;
    const partial = (spec.content.match(/◐ Partial/g) || []).length;
    const audit = (spec.content.match(/🧪 Needs Audit/g) || []).length;
    const complete = (spec.content.match(/✓ Complete/g) || []).length;
    const priorityP0 = (spec.content.match(/\| P0 \|/g) || []).length;
    const coverage = String(parseFrontmatter(spec.content).implementation_coverage || '');
    return { id: spec.id, type: spec.type, status: spec.status, coverage, complete, partial, missing, audit, priorityP0, path: spec.path };
  });
  if (asJson) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }
  for (const row of rows) {
    console.log(`${row.id.padEnd(34)} ${String(row.coverage).padEnd(5)} complete:${String(row.complete).padStart(2)} partial:${String(row.partial).padStart(2)} missing:${String(row.missing).padStart(2)} audit:${String(row.audit).padStart(2)} P0:${String(row.priorityP0).padStart(2)}  ${row.path}`);
  }
}

function createSpec(type, slug) {
  const dynamicTemplates = {
    implementation: templates.spec,
    decision: templates.spec,
    'clone-exact': templates.cloneExact,
  };
  const templatePath = templates[type] || dynamicTemplates[type];
  if (!templatePath) {
    console.error(`Unknown type: ${type}`);
    process.exit(1);
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug || '')) {
    console.error('Slug must be lowercase kebab-case, e.g. viewer-fill-panel');
    process.exit(1);
  }
  const targetDir = path.join(specsRoot, type === 'bug' ? 'bugs' : type === 'probe' ? 'probes' : type === 'implementation' ? 'implementation' : type === 'decision' ? 'decisions' : type === 'parity' || type === 'clone-exact' ? 'parity' : 'specs');
  const targetPath = path.join(targetDir, `${slug}.md`);
  if (fs.existsSync(targetPath)) {
    console.error(`Spec already exists: ${path.relative(repoRoot, targetPath)}`);
    process.exit(1);
  }
  let content = fs.readFileSync(templatePath, 'utf8');
  const title = titleFromSlug(slug);
  content = content
    .replace(/replace-with-unique-id/g, slug)
    .replace(/type: spec/g, `type: ${type}`)
    .replace(/surface: Replace with feature name/g, `surface: ${title}`)
    .replace(/# Replace With Feature Name/g, `# ${title}`)
    .replace(/# Replace With Surface Name/g, `# ${title}`)
    .replace(/# Replace With Bug Title/g, `# ${title}`)
    .replace(/# Replace With Probe Name/g, `# ${title}`)
    .replace(/surface: Replace with clone target/g, `surface: ${title}`)
    .replace(/# Replace With Clone Target/g, `# ${title}`)
    .replace(/replace-with-clone-target/g, slug)
    .replace(/surface: Replace with surface name/g, `surface: ${title}`)
    .replace(/surface: Replace with bug surface/g, `surface: ${title}`)
    .replace(/surface: Replace with probe target/g, `surface: ${title}`);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(targetPath, content);
  console.log(path.relative(repoRoot, targetPath));
}

const [command, ...args] = process.argv.slice(2);
const asJson = args.includes('--json');
const cleanArgs = args.filter((arg) => arg !== '--json');
const priorityIndex = cleanArgs.indexOf('--priority');
const priorityFilter = priorityIndex >= 0 ? cleanArgs[priorityIndex + 1] || '' : '';
const commandArgs = priorityIndex >= 0 ? cleanArgs.filter((_, index) => index !== priorityIndex && index !== priorityIndex + 1) : cleanArgs;

switch (command) {
  case 'list':
    listSpecs(readSpecs(), asJson);
    break;
  case 'find': {
    const query = cleanArgs.join(' ');
    if (!query) {
      usage();
      process.exit(1);
    }
    listSpecs(searchSpecs(query), asJson);
    break;
  }
  case 'show': {
    const spec = findSpec(cleanArgs[0]);
    if (!spec) {
      console.error(`Spec not found: ${cleanArgs[0] || ''}`);
      process.exit(1);
    }
    console.log(spec.content.trimEnd());
    break;
  }
  case 'checklist': {
    const spec = findSpec(cleanArgs[0]);
    if (!spec) {
      console.error(`Spec not found: ${cleanArgs[0] || ''}`);
      process.exit(1);
    }
    printChecklist(spec);
    break;
  }
  case 'coverage':
    coverageReport(asJson);
    break;
  case 'gaps':
    if (priorityFilter && !/^P[0-3]$/.test(priorityFilter)) {
      console.error('--priority must be P0, P1, P2, or P3');
      process.exit(1);
    }
    printGaps(asJson, priorityFilter);
    break;
  case 'acceptance':
    printAcceptance(commandArgs[0], commandArgs.slice(1).join(' '), asJson);
    break;
  case 'evidence-add':
    addEvidenceRecord(commandArgs);
    break;
  case 'done-check':
    doneCheck(commandArgs[0], commandArgs.slice(1).join(' '), asJson);
    break;
  case 'prompt':
    printPrompt(commandArgs[0], commandArgs.slice(1).join(' '));
    break;
  case 'clone-exact':
    console.log(cloneExactPrompt(commandArgs));
    break;
  case 'new':
    createSpec(commandArgs[0], commandArgs[1]);
    break;
  case 'validate':
    validateSpecs();
    break;
  case undefined:
  case 'help':
  case '--help':
  case '-h':
    usage();
    break;
  default:
    console.error(`Unknown command: ${command}`);
    usage();
    process.exit(1);
}
