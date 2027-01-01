import { Codex } from '@openai/codex-sdk';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

import {
  agentDesignMethodPrompt,
  normalizeAgentDesignMethod,
} from '../viewer_app/viewer-app/agent-design-methods.js';
import {
  ensureDesignReference,
  publicDesignReference,
  selectDesignReference,
} from './design-reference-library.mjs';

const MAX_PROMPT_LENGTH = 20_000;
const MAX_RECOVERY_MESSAGES = 10;
const LEGACY_INSTANT_ACTION_TYPES = new Set([
  'rename_selection',
  'set_text',
  'set_opacity',
  'set_visibility',
  'set_fill',
  'set_position',
  'set_size',
]);
const PROFESSIONAL_OPERATION_TYPES = new Set([
  ...LEGACY_INSTANT_ACTION_TYPES,
  'patch_node',
  'create_node',
  'delete_node',
  'duplicate_node',
  'reparent_node',
]);

const INSTANT_ACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', enum: [...PROFESSIONAL_OPERATION_TYPES] },
    targetId: { type: 'string' },
    parentId: { type: 'string' },
    ref: { type: 'string' },
    value: { type: 'string' },
    payload: { type: 'string' },
    index: { type: 'number' },
    x: { type: 'number' },
    y: { type: 'number' },
    width: { type: 'number' },
    height: { type: 'number' },
  },
  required: ['type', 'targetId', 'parentId', 'ref', 'value', 'payload', 'index', 'x', 'y', 'width', 'height'],
};

export const INSTANT_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    text: { type: 'string' },
    actions: {
      type: 'array',
      maxItems: 96,
      items: INSTANT_ACTION_SCHEMA,
    },
  },
  required: ['text', 'actions'],
};

export const VISUAL_REVIEW_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    text: { type: 'string' },
    reviewStatus: { type: 'string', enum: ['pass', 'repair', 'blocked'] },
    issues: {
      type: 'array',
      maxItems: 12,
      items: { type: 'string' },
    },
    actions: {
      type: 'array',
      maxItems: 96,
      items: INSTANT_ACTION_SCHEMA,
    },
  },
  required: ['text', 'reviewStatus', 'issues', 'actions'],
};

function cleanText(value, maxLength = MAX_PROMPT_LENGTH) {
  return String(value || '').trim().slice(0, maxLength);
}

function recoveryTranscript(messages) {
  if (!Array.isArray(messages)) return '';
  return messages
    .slice(-MAX_RECOVERY_MESSAGES)
    .map((message) => {
      const role = message?.role === 'assistant' ? 'Assistant' : 'User';
      return `${role}: ${cleanText(message?.content ?? message?.text, 4_000)}`;
    })
    .filter((line) => !line.endsWith(': '))
    .join('\n\n');
}

export function buildCodexPrompt({ prompt, context, messages, includeRecoveryHistory = false, method = 'adaptive' }) {
  const normalizedContext = context && typeof context === 'object' ? context : {};
  const transcript = includeRecoveryHistory ? recoveryTranscript(messages) : '';
  return [
    'You are Codex embedded in the Figmig Agents panel. Work inside the configured Figmig repository only.',
    '',
    'Operating contract:',
    '- Answer review, explanation, and diagnosis requests without editing unless the user asks for a change.',
    '- For build, change, or fix requests, make the requested local edits and run focused non-destructive validation.',
    '- Preserve unrelated user changes in the dirty worktree.',
    '- Never perform external writes, publish, purchase, deploy, or use destructive commands.',
    '- Network access is disabled. If live evidence is unavailable, state that limitation instead of inventing parity details.',
    '- Lead the final response with the outcome and name the important files or validation results.',
    '',
    'Current Figmig canvas context:',
    JSON.stringify(normalizedContext, null, 2),
    '',
    agentDesignMethodPrompt(method, normalizedContext),
    transcript ? `\nRecent conversation restored after a local service restart:\n${transcript}` : '',
    '',
    'Current user request:',
    cleanText(prompt),
  ].filter(Boolean).join('\n');
}

export function buildInstantCodexPrompt({ prompt, context, messages, method = 'adaptive' }) {
  const normalizedContext = context && typeof context === 'object' ? context : {};
  const transcript = recoveryTranscript(messages);
  const broadTransformation = /\b(modern(?:ize)?|beaut(?:y|iful)|redesign|transform|rebuild|reimagine|overhaul|full(?:y)?|complete(?:ly)?|new design)\b/i.test(cleanText(prompt));
  return [
    'You are the Professional & Fast design agent inside Figmig.',
    'Return only the structured response required by the supplied JSON schema.',
    '',
    'Professional & Fast contract:',
    '- Never edit files, run shell commands, emit JavaScript, or suggest eval.',
    '- Fully attempt edit, redesign, and new-design requests directly on the canvas. Never tell the user to switch modes.',
    '- Use the scene array to understand the selected branch. Existing operation IDs must come from scene, selection, or page.',
    '- Allowed operations are patch_node, create_node, delete_node, duplicate_node, and reparent_node.',
    '- Each action must fill every schema field. Use empty strings and 0 for fields irrelevant to that operation.',
    '- patch_node: targetId is an existing node/ref and payload is a JSON-stringified patch object.',
    '- create_node: ref is a unique new:slug, parentId is an existing node/page/ref, index is child position, and payload is a JSON-stringified node spec.',
    '- delete_node: targetId is an existing node/ref.',
    '- duplicate_node: targetId is the source, ref is a unique new:slug, parentId is the destination, index is child position, and payload is a JSON-stringified patch for the clone.',
    '- reparent_node: targetId is an existing node/ref, parentId is the destination, and index is child position.',
    '- Patch/spec keys may include name, type, text, x, y, width, height, rotation, opacity, visible, locked, fill, stroke, strokeWidth, cornerRadius, clipsContent, fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, textAlignHorizontal, textAlignVertical, textAutoResize, layoutMode, layoutWrap, layoutSizingHorizontal, layoutSizingVertical, primaryAxisSizingMode, counterAxisSizingMode, layoutAlign, layoutGrow, itemSpacing, counterAxisSpacing, paddingTop, paddingRight, paddingBottom, paddingLeft, primaryAxisAlignItems, counterAxisAlignItems, fills, strokes, and effects.',
    '- Supported creation types: FRAME, GROUP, SECTION, RECTANGLE, ELLIPSE, TEXT, LINE, and SYMBOL.',
    '- Prefer restyling and reorganizing existing layers; create or delete layers when the prompt clearly asks for a broader redesign.',
    '- Keep all coordinates finite, all sizes positive, and preserve useful user content unless replacement is requested.',
    '- Keep related sibling cards consistently sized and aligned, use the available container width intentionally, and avoid sparse layouts with tiny isolated content.',
    '- In vertical Auto Layout, make full-width children use layoutSizingHorizontal: "FILL" or layoutAlign: "STRETCH". In horizontal Auto Layout, use layoutSizingVertical: "FILL" for full-height children. Do not rely on numeric width while a child remains HUG.',
    '- For a broad visual request, produce a cohesive complete plan rather than refusing. Keep response text concise and describe what will change.',
    broadTransformation
      ? '- BROAD TRANSFORMATION MANDATE: this request asks for a full redesign. Recompose the selected root as a finished design system: establish a clear layout grid, rebuild section hierarchy where needed, set intentional typography, spacing, surfaces, components, and responsive Auto Layout sizing. Use create/delete/reparent operations when the existing structure blocks the concept. Do not return a cosmetic recolor or a handful of property tweaks.'
      : '',
    '- The rendered result will be screenshot-reviewed. Build a complete, coherent composition now; avoid isolated decorative micro-layers or changes that only sound good in text.',
    '',
    'Current Figmig canvas context:',
    JSON.stringify(normalizedContext, null, 2),
    '',
    agentDesignMethodPrompt(method, normalizedContext),
    transcript ? `\nRecent conversation:\n${transcript}` : '',
    '',
    'Current user request:',
    cleanText(prompt),
  ].filter(Boolean).join('\n');
}

export function buildVisualReviewPrompt({ prompt, context, previousResponse, pass = 1, method = 'adaptive' }) {
  const normalizedContext = context && typeof context === 'object' ? context : {};
  const broadTransformation = /\b(modern(?:ize)?|beaut(?:y|iful)|redesign|transform|rebuild|reimagine|overhaul|full(?:y)?|complete(?:ly)?|new design)\b/i.test(cleanText(prompt));
  return [
    'You are the visual QA and repair pass for Professional & Fast inside Figmig.',
    'When two images are attached, the first is BEFORE the edit and the second is AFTER. When one image is attached, it is the AFTER result and no baseline was available.',
    'Return only the structured response required by the supplied JSON schema.',
    '',
    'Visual review contract:',
    '- Judge the pixels, not the previous agent claim. Compare BEFORE with AFTER and confirm the original request is visibly satisfied.',
    '- reviewStatus must be pass only when the visible result satisfies the request and improves or preserves hierarchy, readability, balance, and finish.',
    '- Use reviewStatus repair only with a non-empty safe action plan. Use reviewStatus blocked with actions: [] when a required asset/evidence is missing or the issue cannot be repaired safely. Never turn an inability to repair into a pass.',
    '- Check clipping, overflow, overlap, off-canvas placement, broken hierarchy, awkward scale, weak contrast, inconsistent spacing/alignment, accidental tiny decorations, and changes outside the requested scope.',
    '- Reject empty image carriers, generic avatars/silhouettes, placeholder copy, fabricated brand assets, or invented substitutes when the request calls for a specific existing person, image, logo, or file asset.',
    '- Verify every objective-critical element named in the request is visibly present. A polished composition that omits a required asset, section, state, or interaction is not a pass.',
    '- Reject sparse compositions where cards or controls become tiny islands inside a much larger container, or where excessive unused space weakens the layout.',
    '- Related sibling cards must use consistent widths and alignment unless their content clearly requires a deliberate difference. Body copy must remain readable at the screenshot scale.',
    broadTransformation
      ? '- FULL-REDESIGN GATE: the AFTER image must be structurally unmistakable from BEFORE across composition, hierarchy, section geometry, typography scale/rhythm, spacing, and surface language. A recolor, small polish, or the same layout with renamed layers fails. Require a meaningful improvement, not change for its own sake.'
      : '- For a narrow edit, require the requested delta without demanding unrelated structural change.',
    '- When Auto Layout causes narrow or uneven children, repair the sizing semantics with layoutSizingHorizontal/layoutSizingVertical FILL, layoutAlign STRETCH, or layoutGrow as appropriate; a numeric width alone is not a reliable repair.',
    '- After every repair, reassess the entire screenshot for new regressions; do not focus only on the previous issue.',
    '- If the rendered result is visually sound, return reviewStatus: "pass", issues: [], actions: [], and a concise evidence-based pass message.',
    '- If a meaningful repairable issue is visible, return reviewStatus: "repair", list the issues, and return the smallest coherent corrective plan using patch_node, create_node, delete_node, duplicate_node, or reparent_node.',
    '- Existing IDs must come from scene, selection, or page. Every action must fill every schema field; use empty strings and 0 for irrelevant fields.',
    '- Never edit files, run tools, or merely describe a repair. The actions are the repair.',
    '',
    `Review pass: ${Math.max(Number(pass) || 1, 1)}`,
    'Original user request:',
    cleanText(prompt),
    '',
    'Previous agent report:',
    cleanText(previousResponse, 8_000),
    '',
    'Current Figmig canvas context:',
    JSON.stringify(normalizedContext, null, 2),
    '',
    'The result must also satisfy the selected method:',
    agentDesignMethodPrompt(method, normalizedContext),
  ].join('\n');
}

function selectedDesignReferencePrompt(reference) {
  return [
    'SELECTED VISUAL REFERENCE:',
    `- ID: ${reference.id}`,
    `- Title: ${reference.title}`,
    `- Source: ${reference.sourceUrl}`,
    '- Use the attached screenshot only as evidence for composition, hierarchy, spacing, type rhythm, surface treatment, and art direction.',
    '- Synthesize it with the user request and current canvas. Do not reproduce its brand, content, assets, exact layout, or trade dress.',
  ].join('\n');
}

export async function withDesignMethodReferenceImages(methodId, callback, options = {}) {
  const reference = selectDesignReference(methodId, options);
  if (!reference) return callback([], null);
  const imagePath = await ensureDesignReference(reference, options);
  const selection = imagePath ? publicDesignReference(reference) : null;
  return callback(imagePath ? [imagePath] : [], selection);
}

function decodedVisualReviewImage(imageDataUrl) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i.exec(String(imageDataUrl || ''));
  if (!match) {
    throw Object.assign(new Error('Visual review requires a PNG, JPEG, or WebP screenshot.'), { statusCode: 400 });
  }
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) {
    throw Object.assign(new Error('Visual review screenshot must be between 1 byte and 5 MB.'), { statusCode: 413 });
  }
  const extension = match[1].toLowerCase() === 'image/jpeg' ? 'jpg' : match[1].split('/')[1].toLowerCase();
  return { bytes, extension };
}

async function availableChromeExecutable() {
  const candidates = [
    process.env.FIGMIG_CHROME_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Continue to the next common executable location.
    }
  }
  return '';
}

async function renderVisualReviewSvg(svgMarkup, imagePath, width, height) {
  const markup = String(svgMarkup || '');
  if (!markup.includes('<svg') || markup.length > 5_500_000) {
    throw Object.assign(new Error('Visual review SVG is missing or too large.'), { statusCode: 413 });
  }
  const executablePath = await availableChromeExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    const viewport = {
      width: Math.min(Math.max(Math.round(Number(width) || 640), 64), 1_600),
      height: Math.min(Math.max(Math.round(Number(height) || 640), 64), 1_600),
    };
    const page = await browser.newPage({ viewport });
    await page.route('http://**/*', (route) => route.abort());
    await page.route('https://**/*', (route) => route.abort());
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#fff}svg{display:block;width:100%;height:100%}</style>${markup}`, {
      waitUntil: 'load',
    });
    await page.screenshot({ path: imagePath, type: 'jpeg', quality: 88 });
    await page.close();
  } finally {
    await browser.close();
  }
}

async function writeVisualReviewImage(directory, visualReview, basename) {
  if (!visualReview?.imageDataUrl && !visualReview?.svgMarkup) return '';
  if (visualReview.imageDataUrl) {
    const { bytes, extension } = decodedVisualReviewImage(visualReview.imageDataUrl);
    const imagePath = path.join(directory, `${basename}.${extension}`);
    await writeFile(imagePath, bytes, { flag: 'wx' });
    return imagePath;
  }
  const imagePath = path.join(directory, `${basename}.jpg`);
  await renderVisualReviewSvg(
    visualReview.svgMarkup,
    imagePath,
    visualReview.width,
    visualReview.height,
  );
  return imagePath;
}

async function withVisualReviewImages(visualReview, callback) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'figmig-visual-review-'));
  try {
    const beforeImagePath = await writeVisualReviewImage(directory, {
      imageDataUrl: visualReview?.beforeImageDataUrl,
      svgMarkup: visualReview?.beforeSvgMarkup,
      width: visualReview?.beforeWidth,
      height: visualReview?.beforeHeight,
    }, 'before-selection');
    const afterImagePath = await writeVisualReviewImage(directory, visualReview, 'after-selection');
    if (!afterImagePath) {
      throw Object.assign(new Error('Visual review requires an AFTER screenshot.'), { statusCode: 400 });
    }
    return await callback({ beforeImagePath, afterImagePath });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function parseInstantResponse(value, context = {}) {
  let parsed;
  try {
    parsed = typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    throw Object.assign(new Error('Codex returned invalid Professional & Fast actions.'), { statusCode: 502 });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Object.assign(new Error('Codex returned invalid Professional & Fast actions.'), { statusCode: 502 });
  }
  const selectedId = cleanText(context?.selection?.id, 300);
  const pageId = cleanText(context?.page?.id, 300);
  const existingIds = new Set([
    selectedId,
    pageId,
    ...(Array.isArray(context?.scene) ? context.scene.map((node) => cleanText(node?.id, 300)) : []),
  ].filter(Boolean));
  const isReference = (id) => existingIds.has(id) || /^new:[a-z0-9][a-z0-9_-]{0,79}$/i.test(id);
  const actions = (Array.isArray(parsed.actions) ? parsed.actions : [])
    .slice(0, 96)
    .map((action) => ({
      type: cleanText(action?.type, 80),
      targetId: cleanText(action?.targetId, 300),
      parentId: cleanText(action?.parentId, 300),
      ref: cleanText(action?.ref, 100),
      value: cleanText(action?.value, 20_000),
      payload: cleanText(action?.payload, 40_000),
      index: Number(action?.index),
      x: Number(action?.x),
      y: Number(action?.y),
      width: Number(action?.width),
      height: Number(action?.height),
    }))
    .filter((action) => {
      if (!PROFESSIONAL_OPERATION_TYPES.has(action.type)) return false;
      if (![action.index, action.x, action.y, action.width, action.height].every(Number.isFinite)) return false;
      if (LEGACY_INSTANT_ACTION_TYPES.has(action.type)) {
        return !!selectedId && action.targetId === selectedId;
      }
      let payload = {};
      if (action.payload) {
        try {
          payload = JSON.parse(action.payload);
        } catch {
          return false;
        }
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
      }
      if (action.type === 'create_node') {
        return /^new:[a-z0-9][a-z0-9_-]{0,79}$/i.test(action.ref) && isReference(action.parentId);
      }
      if (!isReference(action.targetId)) return false;
      if (action.type === 'duplicate_node') {
        return /^new:[a-z0-9][a-z0-9_-]{0,79}$/i.test(action.ref) && isReference(action.parentId);
      }
      if (action.type === 'reparent_node') return isReference(action.parentId);
      return true;
    });
  const text = cleanText(parsed.text, 100_000)
    || (actions.length ? 'Ready to apply the professional design update.' : 'No canvas changes were needed for this request.');
  return { text, actions };
}

export function parseVisualReviewResponse(value, context = {}) {
  let parsed;
  try {
    parsed = typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    throw Object.assign(new Error('Codex returned an invalid visual review.'), { statusCode: 502 });
  }
  const result = parseInstantResponse(parsed, context);
  const requestedStatus = ['pass', 'repair', 'blocked'].includes(parsed?.reviewStatus)
    ? parsed.reviewStatus
    : '';
  let reviewStatus = requestedStatus || (result.actions.length ? 'repair' : 'blocked');
  if (reviewStatus === 'pass' && result.actions.length) reviewStatus = 'repair';
  if (reviewStatus === 'repair' && !result.actions.length) reviewStatus = 'blocked';
  const issues = (Array.isArray(parsed?.issues) ? parsed.issues : [])
    .map((issue) => cleanText(issue, 1_000))
    .filter(Boolean)
    .slice(0, 12);
  return { ...result, reviewStatus, issues };
}

export function createSdkAdapter({
  workingDirectory,
  model = 'gpt-5.6-sol',
  reasoningEffort = 'medium',
  sandboxMode = 'workspace-write',
  apiKey,
} = {}) {
  const codex = new Codex(apiKey ? { apiKey } : undefined);
  const threadOptions = {
    model,
    sandboxMode,
    workingDirectory,
    skipGitRepoCheck: false,
    modelReasoningEffort: reasoningEffort,
    networkAccessEnabled: false,
    webSearchMode: 'disabled',
    approvalPolicy: 'never',
  };
  return {
    startThread() {
      return codex.startThread(threadOptions);
    },
    resumeThread(id) {
      return codex.resumeThread(id, threadOptions);
    },
    async run(thread, input, options) {
      return thread.run(input, options);
    },
    threadId(thread) {
      return thread.id;
    },
  };
}

export class CodexAgentService {
  constructor({
    adapter,
    instantAdapter = adapter,
    adapterFactory = null,
    instantAdapterFactory = null,
    store,
    timeoutMs = 8 * 60_000,
  }) {
    this.adapter = adapter;
    this.instantAdapter = instantAdapter;
    this.adapterFactory = adapterFactory;
    this.instantAdapterFactory = instantAdapterFactory;
    this.store = store;
    this.timeoutMs = timeoutMs;
    this.threads = new Map();
    this.inFlight = new Set();
  }

  async reply({
    threadId,
    prompt,
    messages,
    context,
    mode = 'standard',
    model = 'gpt-5.6-sol',
    effort = 'medium',
    method = 'adaptive',
    phase = 'task',
    visualReview = null,
  }) {
    const clientThreadId = cleanText(threadId, 200);
    const userPrompt = cleanText(prompt);
    const selectedMethod = normalizeAgentDesignMethod(method);
    if (!clientThreadId) throw Object.assign(new Error('threadId is required.'), { statusCode: 400 });
    if (!userPrompt) throw Object.assign(new Error('prompt is required.'), { statusCode: 400 });
    if (this.inFlight.has(clientThreadId)) {
      throw Object.assign(new Error('This chat already has a running Codex turn.'), { statusCode: 409 });
    }

    this.inFlight.add(clientThreadId);
    try {
      if (mode === 'instant') {
        const activeInstantAdapter = this.instantAdapterFactory
          ? this.instantAdapterFactory({ model, reasoningEffort: effort })
          : this.instantAdapter;
        const instantThread = activeInstantAdapter.startThread();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(new Error('Codex turn timed out.')), this.timeoutMs);
        timeout.unref?.();
        try {
          const reviewPhase = phase === 'visual-review';
          const runStructuredTurn = (input) => activeInstantAdapter.run(instantThread, input, {
              signal: controller.signal,
              outputSchema: reviewPhase ? VISUAL_REVIEW_RESPONSE_SCHEMA : INSTANT_RESPONSE_SCHEMA,
            });
          let designReference = null;
          const result = reviewPhase
            ? await withVisualReviewImages(visualReview, ({ beforeImagePath, afterImagePath }) => runStructuredTurn([
                {
                  type: 'text',
                  text: buildVisualReviewPrompt({
                    prompt: userPrompt,
                    context,
                    previousResponse: visualReview?.previousResponse,
                    pass: visualReview?.pass,
                    method: selectedMethod,
                  }),
                },
                ...(beforeImagePath ? [{ type: 'local_image', path: beforeImagePath }] : []),
                { type: 'local_image', path: afterImagePath },
              ]))
            : await withDesignMethodReferenceImages(selectedMethod, (referencePaths, selectedReference) => {
                designReference = selectedReference;
                const textInput = [buildInstantCodexPrompt({
                  prompt: userPrompt,
                  context,
                  messages,
                  method: selectedMethod,
                }), selectedReference ? selectedDesignReferencePrompt(selectedReference) : '']
                  .filter(Boolean)
                  .join('\n\n');
                return runStructuredTurn(referencePaths.length
                  ? [
                      { type: 'text', text: textInput },
                      { type: 'local_image', path: referencePaths[0] },
                    ]
                  : textInput);
              });
          return {
            ...(reviewPhase
              ? parseVisualReviewResponse(result?.finalResponse, context)
              : parseInstantResponse(result?.finalResponse, context)),
            mode: 'instant',
            threadId: clientThreadId,
            reviewed: reviewPhase,
            designReference,
          };
        } finally {
          clearTimeout(timeout);
        }
      }

      const activeAdapter = this.adapterFactory
        ? this.adapterFactory({ model, reasoningEffort: effort })
        : this.adapter;
      let entry = this.threads.get(clientThreadId);
      let includeRecoveryHistory = false;
      if (!entry || entry.model !== model || entry.effort !== effort) {
        const saved = await this.store.getThread(clientThreadId);
        entry = {
          thread: saved?.codexThreadId
            ? activeAdapter.resumeThread(saved.codexThreadId)
            : activeAdapter.startThread(),
          adapter: activeAdapter,
          model,
          effort,
        };
        includeRecoveryHistory = !saved?.codexThreadId;
        this.threads.set(clientThreadId, entry);
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(new Error('Codex turn timed out.')), this.timeoutMs);
      timeout.unref?.();
      try {
        const result = await entry.adapter.run(entry.thread, buildCodexPrompt({
          prompt: userPrompt,
          context,
          messages,
          includeRecoveryHistory,
          method: selectedMethod,
        }), { signal: controller.signal });
        const text = cleanText(result?.finalResponse, 100_000);
        if (!text) throw new Error('Codex returned an empty response.');
        const codexThreadId = cleanText(entry.adapter.threadId(entry.thread), 300);
        if (codexThreadId) await this.store.setThread(clientThreadId, codexThreadId);
        return { text, actions: [], mode: 'standard', threadId: clientThreadId };
      } finally {
        clearTimeout(timeout);
      }
    } finally {
      this.inFlight.delete(clientThreadId);
    }
  }
}
