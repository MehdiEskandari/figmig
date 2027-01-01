// engine-host.js

import { EngineHost } from './engine-host/host.js';

const forceMockEngine = (typeof __FIGMIG_PRODUCTION__ === 'undefined' || __FIGMIG_PRODUCTION__ !== true)
  && new URLSearchParams(window.location.search).get('figmaViewerEngine') === 'mock';

window.FigmaViewerEngineHost = {
  createHost(options) {
    return new EngineHost({
      ...(options || {}),
      forceMockEngine: options?.forceMockEngine === true || forceMockEngine,
    });
  },
};
