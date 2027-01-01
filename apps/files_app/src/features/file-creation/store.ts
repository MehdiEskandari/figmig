import { createStore } from 'zustand/vanilla';
import { checkedCreation, convertedFile, createFile, CreationError } from './api';
import type { CreationScope, FileCreationHost, CreationProgress } from './types';
interface CreationState {
  kind: 'create' | 'import' | null; progress: CreationProgress | null; error: string;
  sync(): void; cancel(reason?: 'user' | 'scope'): void;
  create(opener?: HTMLElement | null): Promise<void>; importFile(file: File): Promise<void>;
}
export function createFileCreationStore(host: FileCreationHost, clock = { now: Date.now, setInterval: globalThis.setInterval.bind(globalThis), clearInterval: globalThis.clearInterval.bind(globalThis) }) {
  type Task = { scope: CreationScope; controller: AbortController; waitingWorkspace: boolean; file?: File; timer?: ReturnType<typeof setInterval>; started: number };
  let pending: Task | null = null;
  return createStore<CreationState>()((set, get) => {
    function same(task: Task) {
      const now = host.scope();
      return now.identity === task.scope.identity && now.route === task.scope.route && (task.waitingWorkspace || now.view === task.scope.view && now.workspaceId === task.scope.workspaceId && now.role === task.scope.role);
    }
    function stopClock(task: Task) { if (task.timer !== undefined) clock.clearInterval(task.timer); task.timer = undefined; task.started = 0; }
    function finish(task: Task) { stopClock(task); if (pending !== task) return; pending = null; task.controller.abort(); set({ kind: null, progress: null }); }
    function current(task: Task) { if (pending !== task || task.controller.signal.aborted) return false; if (!same(task)) { get().cancel('scope'); return false; } return true; }
    function begin(kind: 'create' | 'import', file?: File) {
      get().sync(); if (pending || !host.scope().identity) return null;
      const task: Task = { scope: { ...host.scope() }, controller: new AbortController(), waitingWorkspace: false, file, started: 0 }; pending = task; set({ kind, error: '', progress: null }); return task;
    }
    function request(task: Task): FileCreationHost['request'] { return (url, init) => { if (!current(task)) throw new DOMException('File context changed', 'AbortError'); return host.request(url, init); }; }
    function progress(task: Task, stage: CreationProgress['stage'], percent: number | null = null) {
      if (!current(task) || !task.file) return;
      const model = { stage, name: task.file.name, percent, elapsedMs: task.started ? clock.now() - task.started : 0 };
      set({ progress: model }); host.progress(model, () => { if (pending === task) get().cancel(); });
    }
    return {
      kind: null, progress: null, error: '',
      sync() { if (pending) current(pending); },
      cancel(reason = 'user') {
        const task = pending; if (!task) return;
        finish(task); if (task.waitingWorkspace) host.cancelWorkspace();
        if (task.file) { host.progress(null); if (reason === 'user') host.notify(`Import cancelled: ${task.file.name}`); }
      },
      async create(opener) {
        const task = begin('create'); if (!task) return;
        try {
          if (!task.scope.workspaceId) {
            task.waitingWorkspace = true; const workspace = await host.createWorkspace();
            if (!current(task) || !workspace || host.scope().workspaceId !== workspace.id) return;
            task.scope = { ...host.scope() }; task.waitingWorkspace = false;
          }
          if (!current(task) || !task.scope.workspaceId) return;
          const draft = task.scope.route === 'drafts';
          if (!draft && !['owner','admin','editor'].includes(task.scope.role)) { host.gate('role', task.scope, opener); return; }
          const document = await createFile(request(task), task.scope.workspaceId, draft, task.controller.signal);
          if (!current(task)) return;
          finish(task); host.created(document);
        } catch (error) {
          if (!current(task)) return;
          if (error instanceof CreationError && [402,403].includes(error.status)) host.gate(error.status === 402 ? 'quota' : 'role', task.scope, opener);
          else { const message = error instanceof Error ? error.message : 'Could not create file'; set({ error: message }); host.notify(message); }
        } finally { finish(task); }
      },
      async importFile(file) {
        if (!host.scope().workspaceId) { host.notify('Pick a workspace first'); return; }
        const task = begin('import', file); if (!task) return;
        try {
          const form = new FormData(); form.append('file', file, file.name);
          let token = await host.token(false); if (!current(task)) return;
          if (!token) { host.expired(); throw new CreationError('Session expired'); }
          const upload = () => {
            progress(task, 'uploading', 0);
            return host.upload(`${host.converterBase().replace(/\/+$/, '')}/api/convert`, form, { accessToken: token!, signal: task.controller.signal,
              onProgress: percent => { if (!task.started) progress(task, 'uploading', Math.max(0, Math.min(100, Math.round(percent)))); },
              onUploadComplete: () => { if (!current(task) || task.started) return; task.started = clock.now(); progress(task, 'processing'); task.timer = clock.setInterval(() => progress(task, 'processing'), 1000); },
            });
          };
          let response = await upload(); if (!current(task)) return;
          if (response.status === 401) {
            stopClock(task); token = await host.token(true); if (!current(task)) return;
            if (token) response = await upload();
          }
          if (!current(task)) return;
          if (response.status === 401) { host.expired(); throw new CreationError('Session expired'); }
          const conversion = convertedFile(await checkedCreation(response, 'Conversion failed'), host.converterBase());
          if (!current(task)) return;
          stopClock(task); progress(task, 'finalizing');
          const claim = await request(task)('/v1/auth/job-assets/claim', { method: 'POST', signal: task.controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job_id: conversion.jobId }) });
          if (!current(task)) return;
          if (!claim.ok) throw new CreationError(`Could not claim imported assets (${claim.status})`);
          await host.ensureAssetSession(); if (!current(task)) return;
          progress(task, 'creating');
          const document = await createFile(request(task), task.scope.workspaceId, true, task.controller.signal, { name: file.name.replace(/\.[^.]+$/, '') || 'Untitled', source: conversion });
          if (!current(task)) return;
          finish(task); host.progress(null); host.notify(`Imported ${document.name}`); host.created(document);
        } catch (error) {
          if (!current(task)) return;
          const message = `Import failed: ${error instanceof Error ? error.message : String(error)}`; set({ error: message }); host.progress(null); host.notify(message);
        } finally { finish(task); }
      },
    };
  });
}
