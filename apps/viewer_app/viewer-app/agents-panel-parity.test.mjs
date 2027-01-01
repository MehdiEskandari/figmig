import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const appRoot = new URL('../', import.meta.url);

test('Agents rail opens the persistent Figma chat sidebar', async () => {
  const [html, css, source, state, sidebar, menus, store] = await Promise.all([
    readFile(new URL('index.html', appRoot), 'utf8'),
    readFile(new URL('viewer.css', appRoot), 'utf8'),
    readFile(new URL('viewer-app.js', appRoot), 'utf8'),
    readFile(new URL('state/create-state.js', appRoot), 'utf8'),
    readFile(new URL('src/components/organisms/AgentsWorkspaceSidebar.tsx', appRoot), 'utf8'),
    readFile(new URL('src/components/molecules/AgentsWorkspaceMenus.tsx', appRoot), 'utf8'),
    readFile(new URL('src/features/agents-workspace/store.ts', appRoot), 'utf8'),
  ]);

  const rail = await readFile(new URL('src/components/organisms/SidebarNavigation.tsx', appRoot), 'utf8');
  assert.match(rail, /\['file', 'agents', 'assets'\]/);
  assert.match(rail, /data-sidebar-mode=\{mode\}/);
  assert.match(rail, /aria-label=\{mode\[0\]/);
  assert.match(html, /id="agents-sidebar"[^>]+aria-label="Figmig agent chats"/);
  assert.match(css, /\.app\.is-agents-sidebar\s*\{[\s\S]*--sidebar-width:\s*386px\s*!important/);
  assert.match(css, /\.agents-panel-header\s*\{[\s\S]*height:\s*56px/);
  assert.match(store, /view:'chats'/);
  assert.doesNotMatch(state, /agentsView|agentsDraft|agentsSending|agentsError/);
  assert.match(sidebar, /placeholder="Search chat history"/);
  assert.match(sidebar, /placeholder="Describe your idea"/);
  assert.match(sidebar, /data-agents-action="toggle-mode-menu"/);
  assert.match(source, /label:\s*'Standard'/);
  assert.match(source, /label:\s*'Professional & Fast'/);
  assert.match(source, /options: \{ mode: agentsModeDefinitions, model: agentsModelDefinitions, effort: agentsEffortDefinitions, method: agentsMethodDefinitions \}/);
  assert.match(menus, /data-agents-settings-section/);
  assert.ok(menus.includes('data-agents-${key}'));
  assert.match(menus, /model/);
  assert.match(menus, /effort/);
  assert.match(menus, /role="menuitemradio"/);
  assert.match(state, /agentsMode:\s*'standard'/);
  assert.match(state, /agentsModel:\s*'gpt-5\.6-sol'/);
  assert.match(state, /agentsEffort:\s*'medium'/);
  assert.match(state, /agentsMethod:\s*'adaptive'/);
  assert.match(css, /\.agents-mode-menu\s*\{[\s\S]*width:\s*248px/);
  assert.match(css, /\.agents-mode-menu\s*\{[\s\S]*max-height:\s*min\(520px/);
  assert.match(source, /window\.FigmigAgents\s*=\s*\{/);
});

test('Codex integration stays behind an explicit host bridge', async () => {
  const source = await readFile(new URL('viewer-app.js', appRoot), 'utf8');
  const prompt = await readFile(new URL('viewer-app/agents-prompt-controller.js', appRoot), 'utf8');

  assert.match(source, /FigmigAgents\.connect requires a bridge with send\(\), run\(\), or chat\(\)/);
  assert.match(source, /context:\s*agentsSelectionContext\(\)/);
  assert.doesNotMatch(source, /OPENAI_API_KEY|api\.openai\.com/);
  assert.doesNotMatch(source, /\beval\s*\(|new Function\s*\(/);
  assert.match(source, /historyLabel:\s*'instant agent edit'/);
  assert.match(source, /pushLocalHistorySnapshot\('professional agent design'/);
  assert.match(source, /'create_node'[\s\S]*'delete_node'[\s\S]*'duplicate_node'[\s\S]*'reparent_node'/);
  assert.match(source, /const scene = sceneIds\.map/);
  assert.match(source, /layoutSizingHorizontal/);
  assert.match(source, /layoutGrow/);
  assert.match(source, /agentsBlobDataUrl/);
  assert.match(source, /agentsVisualReviewSafeSvg/);
  assert.match(source, /rasterizeSvgMarkupToBlob/);
  assert.match(prompt, /beforeImageDataUrl:\s*beforeVisualReview/);
  assert.match(prompt, /Capturing the current design/);
  assert.match(prompt, /phase:\s*'visual-review'/);
  assert.match(prompt, /review\.reviewStatus\s*!==\s*'pass'/);
  assert.match(prompt, /Visual check did not pass/);
  assert.match(source, /model:\s*state\.agentsModel/);
  assert.match(source, /effort:\s*state\.agentsEffort/);
  assert.match(source, /method:\s*state\.agentsMethod/);
  assert.match(prompt, /Object\.freeze\(\{ \.\.\.request\.preferences \}\)/);
  assert.match(source, /agentsFileDesignEvidence/);
  assert.match(prompt, /Before\/after visual check passed on the rendered result/);
});
