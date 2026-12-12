/** Request/response calls from main into the renderer, matched by id. */

import type { WebContents } from 'electron';
import { BoardError } from '../board/errors';
import { CH, type BoardOpName, type BoardOps, type BoardReply } from '../shared/ipc';

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class RendererBridge {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private loaded = false;
  private readonly waiting = new Set<(loaded: boolean) => void>();

  constructor(private readonly contents: () => WebContents | undefined) {
    this.reset();
  }

  /** Call when the renderer starts loading. Fails calls in flight and waits for a new ready. */
  reset(): void {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new BoardError('unavailable', 'panel reloaded'));
      this.pending.delete(id);
    }
    this.loaded = false;
    for (const finish of this.waiting) finish(false);
  }

  ready(): void {
    this.loaded = true;
    for (const finish of this.waiting) finish(true);
  }

  async request<K extends BoardOpName>(
    op: K,
    args: BoardOps[K]['args'],
    timeoutMs = 20_000,
  ): Promise<BoardOps[K]['result']> {
    // Timed-out callers must detach even if the renderer never becomes ready.
    if (!this.loaded) {
      const ready = await new Promise<boolean>((resolve) => {
        const finish = (loaded: boolean) => {
          clearTimeout(timer);
          this.waiting.delete(finish);
          resolve(loaded);
        };
        const timer = setTimeout(() => finish(false), timeoutMs);
        this.waiting.add(finish);
      });
      if (!ready || !this.loaded) throw new BoardError('unavailable', 'panel is not ready');
    }
    const wc = this.contents();
    if (!wc || wc.isDestroyed()) throw new BoardError('unavailable', 'panel is not ready');
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new BoardError('unavailable', `panel did not answer ${op} in ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      try {
        wc.send(CH.request, { id, op, args });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  handleReply(reply: BoardReply): void {
    const p = this.pending.get(reply.id);
    if (!p) return;
    this.pending.delete(reply.id);
    clearTimeout(p.timer);
    if (reply.ok) {
      p.resolve(reply.result);
    } else {
      const code = reply.error.code;
      const known = code === 'not_found' || code === 'bad_request' || code === 'conflict' || code === 'unavailable';
      p.reject(new BoardError(known ? code : 'internal', reply.error.message));
    }
  }
}
