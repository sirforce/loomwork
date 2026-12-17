/**
 * The persistent audio player (spec 059): a framework-neutral state machine and a tiny store. The site's root
 * layout renders one player bar and one <audio> element, so playback survives client-side navigation; sections
 * (mix lists, theme nights) only dispatch actions. Pure functions plus one module-level store; the store's
 * `subscribe` follows the Svelte store contract and works from Vue with a shallowRef.
 *
 * States: idle (nothing queued) → loading (asked to play, waiting for the media element) → playing ⇄ paused,
 * → ended (after the last track), or error. Media element events come in as `{ type: 'media' }` and `time` actions.
 */

export interface Track {
  id: string;
  title: string;
  artist?: string;
  src: string;
  /** MIME type of `src`, e.g. audio/mp4. */
  type?: string;
  cover?: string;
  /** Seconds, when known before the media loads. */
  duration?: number;
  /** Peak levels 0-1 for the waveform. */
  waveform?: number[];
  /** Where the track lives on the site (the mix's anchor). */
  href?: string;
}

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';

export interface PlayerState {
  queue: Track[];
  index: number;
  status: PlayerStatus;
  /** Seconds into the current track. */
  position: number;
  duration: number;
  /** Increments on every seek command; the media element applies `position` when it changes. */
  seekRequest: number;
  error?: string;
}

export type PlayerAction =
  | { type: 'load'; queue: Track[]; index?: number }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'toggle' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'seek'; position: number }
  | { type: 'close' }
  | { type: 'time'; position: number; duration?: number }
  | { type: 'media'; event: 'playing' | 'pause' | 'ended' | 'error'; message?: string };

export const INITIAL_PLAYER: PlayerState = { queue: [], index: 0, status: 'idle', position: 0, duration: 0, seekRequest: 0 };

/** "Back" restarts the track when it has played longer than this; otherwise it goes to the previous track. */
export const RESTART_AFTER_SECONDS = 3;

export const currentTrack = (s: PlayerState): Track | undefined => s.queue[s.index];

const select = (s: PlayerState, index: number): PlayerState => ({
  ...s,
  index,
  status: 'loading',
  position: 0,
  duration: s.queue[index]?.duration ?? 0,
  error: undefined,
});

export function playerReducer(s: PlayerState, a: PlayerAction): PlayerState {
  switch (a.type) {
    case 'load': {
      const queue = a.queue.filter((t) => t && typeof t.src === 'string' && t.src);
      if (!queue.length) return s;
      const index = Math.min(Math.max(0, Math.floor(a.index ?? 0)), queue.length - 1);
      return select({ ...s, queue, seekRequest: s.seekRequest }, index);
    }
    case 'play':
      if (!s.queue.length) return s;
      if (s.status === 'ended') return { ...select(s, s.index), seekRequest: s.seekRequest + 1 };
      if (s.status === 'paused' || s.status === 'idle' || s.status === 'error') return { ...s, status: 'loading', error: undefined };
      return s;
    case 'pause':
      return s.status === 'playing' || s.status === 'loading' ? { ...s, status: 'paused' } : s;
    case 'toggle':
      return playerReducer(s, { type: s.status === 'playing' || s.status === 'loading' ? 'pause' : 'play' });
    case 'next':
      return s.index < s.queue.length - 1 ? select(s, s.index + 1) : s;
    case 'prev':
      if (s.position > RESTART_AFTER_SECONDS || s.index === 0) return { ...s, position: 0, seekRequest: s.seekRequest + 1 };
      return select(s, s.index - 1);
    case 'seek': {
      if (!s.queue.length || !Number.isFinite(a.position)) return s;
      const max = s.duration > 0 ? s.duration : Infinity;
      return { ...s, position: Math.min(Math.max(0, a.position), max), seekRequest: s.seekRequest + 1 };
    }
    case 'close':
      return { ...INITIAL_PLAYER, seekRequest: s.seekRequest };
    case 'time':
      if (!s.queue.length) return s;
      return {
        ...s,
        position: Number.isFinite(a.position) ? Math.max(0, a.position) : s.position,
        duration: a.duration !== undefined && Number.isFinite(a.duration) && a.duration > 0 ? a.duration : s.duration,
      };
    case 'media':
      if (!s.queue.length) return s;
      switch (a.event) {
        case 'playing':
          return s.status === 'loading' || s.status === 'paused' ? { ...s, status: 'playing' } : s;
        case 'pause':
          // A new source pauses the element too; only a pause while playing is the visitor's (or the OS's).
          return s.status === 'playing' ? { ...s, status: 'paused' } : s;
        case 'ended':
          return s.index < s.queue.length - 1 ? select(s, s.index + 1) : { ...s, status: 'ended', position: s.duration };
        case 'error':
          return { ...s, status: 'error', error: a.message ?? 'This track could not be played.' };
      }
      return s;
    default:
      return s;
  }
}

export interface PlayerStore {
  getState(): PlayerState;
  dispatch(action: PlayerAction): void;
  /** Svelte store contract: called at once with the current state, returns an unsubscribe function. */
  subscribe(fn: (s: PlayerState) => void): () => void;
}

export function createPlayer(initial: PlayerState = INITIAL_PLAYER): PlayerStore {
  let state = initial;
  const subs = new Set<(s: PlayerState) => void>();
  return {
    getState: () => state,
    dispatch(action) {
      const next = playerReducer(state, action);
      if (next === state) return;
      state = next;
      for (const fn of subs) fn(state);
    },
    subscribe(fn) {
      subs.add(fn);
      fn(state);
      return () => subs.delete(fn);
    },
  };
}

/** The one player of the page. Only browser event handlers dispatch to it, so server renders always see `idle`. */
export const player = createPlayer();

/** "1:05", "12:40". */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** What the operating system shows for the track (Media Session API): title, artist, album and artwork. */
export function mediaSessionMetadata(track: Track, siteName: string) {
  return {
    title: track.title,
    artist: track.artist ?? siteName,
    album: siteName,
    artwork: track.cover ? [{ src: track.cover, sizes: '512x512', type: /\.png($|\?)/i.test(track.cover) ? 'image/png' : 'image/jpeg' }] : [],
  };
}
