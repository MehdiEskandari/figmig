import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesPlatformSources, filesHostCommands, filesHostSelectors } from '../apps/files_app/src/platform/host-manifest.mjs';
const root = fileURLToPath(new URL('../apps/files_app/', import.meta.url));
const virtualId = 'virtual:figmig-files-platform';
const resolvedId = `\0${virtualId}`;

export async function filesPlatformSource(watch = () => {}) {
  const fragments = [];
  for (const relative of filesPlatformSources) {
    const filename = path.resolve(root, relative); watch(filename);
    let source = await fs.readFile(filename, 'utf8');
    // The three standalone utility contracts remain directly testable in Node,
    // but their browser installation is private to this composition scope.
    if (relative === './project-navigation-workflow.js' || relative === './file-context-workflow.js') {
      source = source.replace("})(typeof globalThis !== 'undefined' ? globalThis : window);", '})(platformUtilities);');
      source = source.replace(/\n  if \(typeof module !== 'undefined' && module\.exports\) \{\n    module\.exports = api;\n  \}/, '');
    }
    if (relative === './modules/infra/user-events-transport.js') source = source.replace("})(typeof window !== 'undefined' ? window : globalThis);", '})(platformUtilities);');
    source = source.replaceAll('window.FigmaUserEventsTransport', 'platformUtilities.FigmaUserEventsTransport');
    fragments.push(`\n/* ${relative} */\n${source}`);
    if (relative === './project-navigation-workflow.js') fragments.push('const FigmaFilesProjectNavigation = platformUtilities.FigmaFilesProjectNavigation;');
    if (relative === './file-context-workflow.js') fragments.push('const FigmaFilesContextWorkflow = platformUtilities.FigmaFilesContextWorkflow;');
  }
  const getters = filesHostSelectors.map(name => `get ${name}() { return ${name.startsWith('starred') ? `new Set(${name})` : name}; }`).join(',\n');
  return `let started = false;
export function startFilesPlatform() {
  if (started || document.documentElement.dataset.figmigAuthRedirect === 'true') return;
  started = true;
  const platformUtilities = {};
  try {
${fragments.join('\n;\n')}
    const host = Object.freeze({
      ${filesHostCommands.join(',\n')},
      ${getters},
      setProjectTrashFixtureRole(role) {
        if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) || !['', 'owner', 'viewer'].includes(role)) return false;
        projectTrashFixtureRole = role; return true;
      }
    });
    Object.defineProperty(window, 'FigmigFilesHost', { value: host, configurable: true });
    document.documentElement.dataset.filesPlatformState = 'ready';
  } catch (error) {
    document.documentElement.dataset.filesPlatformState = 'failed';
    const grid = document.getElementById('files-grid');
    if (grid) { grid.setAttribute('aria-busy', 'false'); grid.setAttribute('role', 'alert'); grid.textContent = 'Files could not load. Please refresh the page.'; }
    throw error;
  }
}
`;
}
export function filesPlatformPlugin() {
  return { name: 'figmig-files-platform',
    resolveId(id) { if (id === virtualId) return resolvedId; },
    load(id) { if (id === resolvedId) return filesPlatformSource(filename => this.addWatchFile(filename)); },
  };
}
