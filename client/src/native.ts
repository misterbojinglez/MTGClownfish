/**
 * The iPhone app (ios/): the page and the rules engine are in one app, so what they say to each other is handed over
 * directly instead of through a socket, which iOS would close whenever the app is in the background.
 */
interface EngineWindow {
  webkit?: { messageHandlers?: { engine?: { postMessage(m: string): void } } };
  /** what the app calls: the engine is ready for this page, or has something to say */
  __engine?: { open(): void; message(text: string): void };
}
const w = window as unknown as EngineWindow;
const engine = w.webkit?.messageHandlers?.engine;

/** whether this is the iPhone app */
export const native = !!engine;

/**
 * The relay friends' games are joined through (DEFAULT_RELAY in RelayLink.java; the desktop hears it from its engine,
 * but the app's own may still be loading its cards). ?relayAt= is for testing: the app opens its page itself.
 */
export const RELAY = new URLSearchParams(location.search).get('relayAt') ?? 'https://mtgclownfish-relay.mtgclownfish.workers.dev';

/** A line in the app's log (Documents/log.txt). */
export function appLog(text: string): void {
  engine?.postMessage(`log ${text}`);
}
if (native) {
  window.addEventListener('error', (e) => appLog(`error: ${e.message} (${e.filename}:${e.lineno}:${e.colno})`));
  window.addEventListener('unhandledrejection', (e) => appLog(`rejected: ${(e.reason as Error)?.stack ?? e.reason}`));
  appLog(`page up, ${innerWidth} x ${innerHeight}`);
}

/** What net.ts uses of a WebSocket, over the app's link. It opens once the engine has loaded its cards. */
export class NativeLink {
  readyState: number = WebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;

  constructor() {
    w.__engine = {
      open: () => {
        this.readyState = WebSocket.OPEN;
        this.onopen?.();
      },
      message: (data) => this.onmessage?.({ data }),
    };
    engine!.postMessage('connect');
  }

  send(text: string): void {
    engine!.postMessage(text);
  }

  close(): void {
    this.readyState = WebSocket.CLOSED;
  }
}
