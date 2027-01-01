import { createStore } from 'zustand/vanilla';
import type { AvatarImage, AvatarTransform } from './avatar-image';
import type { AvatarProfile } from './avatar-api';

export interface AvatarHost {
  identity(): string;
  available(): boolean;
  pick(signal: AbortSignal): Promise<File | null>;
  read(file: File): Promise<AvatarImage>;
  export(image: HTMLImageElement, transform: AvatarTransform): Promise<File>;
  upload(file: File, signal: AbortSignal): Promise<AvatarProfile>;
  opened(): void;
  commit(profile: AvatarProfile): void;
  dismissed(reason: 'close' | 'saved' | 'identity'): void;
  error(message: string): void;
}
interface AvatarState extends AvatarTransform {
  phase: 'idle' | 'picking' | 'editing';
  selected: AvatarImage | null;
  busy: boolean;
  error: string;
  open(): Promise<void>;
  close(force?: boolean, reason?: 'close' | 'saved' | 'identity'): boolean;
  zoomTo(zoom: number): void;
  position(x: number, y: number): void;
  save(): Promise<void>;
}
export function createAvatarStore(host: AvatarHost) {
  let generation = 0; let identity = ''; let controller: AbortController | null = null;
  const blank = { phase: 'idle' as const, selected: null, zoom: null, x: 0, y: 0, busy: false, error: '' };
  return createStore<AvatarState>((set, get) => {
    const current = (ticket: number) => {
      if (ticket !== generation) return false;
      if (!identity || host.identity() !== identity) { get().close(true, 'identity'); return false; }
      if (!host.available()) { get().close(true); return false; }
      return true;
    };
    return { ...blank,
      async open() {
        if (get().phase !== 'idle' || !host.available()) return;
        identity = host.identity(); if (!identity) return;
        const ticket = ++generation; const signal = (controller = new AbortController()).signal;
        set({ ...blank, phase: 'picking' });
        try {
          const file = await host.pick(signal);
          if (!current(ticket)) return;
          if (!file) { get().close(); return; }
          const selected = await host.read(file);
          if (!current(ticket)) { selected.release(); return; }
          // Suspend the parent before the child registers shared dialog isolation.
          host.opened(); set({ selected, phase: 'editing' });
        } catch (error) {
          if (!current(ticket)) return;
          get().close(); host.error(error instanceof Error ? error.message : "Couldn't open your image");
        }
      },
      close(force = false, reason = 'close') {
        const { busy, phase, selected } = get();
        if (phase === 'idle' || (busy && !force)) return false;
        generation++; controller?.abort(); controller = null; identity = '';
        set(blank); selected?.release(); host.dismissed(reason); return true;
      },
      zoomTo(zoom) { if (get().phase === 'editing' && !get().busy && Number.isFinite(zoom)) set({ zoom: Math.min(1, Math.max(-0.5, zoom)) }); },
      position(x, y) { if (get().phase === 'editing' && !get().busy && Number.isFinite(x) && Number.isFinite(y)) set({ x, y }); },
      async save() {
        const { selected, busy, phase, zoom, x, y } = get(); const ticket = generation;
        if (phase !== 'editing' || !selected || busy || !current(ticket)) return;
        const signal = controller!.signal;
        set({ busy: true, error: '' });
        try {
          const file = await host.export(selected.image, { zoom, x, y });
          if (!current(ticket)) return;
          const profile = await host.upload(file, signal);
          if (!current(ticket)) return;
          host.commit(profile); get().close(true, 'saved');
        } catch (error) {
          if (current(ticket)) set({ busy: false, error: error instanceof Error ? error.message : "Couldn't save your avatar. Please try again." });
        }
      },
    };
  });
}
