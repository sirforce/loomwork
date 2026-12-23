'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { proxyFetch } from '@/lib/proxy-fetch';
import { itemKey, lockedByOther, modelPresenceBase, newSession, onLeavingEnvironment, readEvents, type PresenceItem, type PresenceState, type PresenceWho } from '@/lib/editing-presence';
import { useOptionalTenant } from '@/lib/tenant-context';

export interface EditingPresence {
  /** Who is here; null until known, and when presence is unavailable (the editor works without it) */
  state: PresenceState | null;
  /** Someone else holds the edit lock: this editor shows the item and does not save */
  lockedBy: PresenceWho | null;
  /** Someone saved the item while it was open here (the newest such save) */
  savedByOther: { version: number; locale?: string; name: string | null } | null;
  /** The thing is no longer there: deleted, or (a component) given another key, while it was open here */
  gone: boolean;
  /** Said once: "Ada took over editing" */
  notice: string | null;
  takeOver: () => Promise<boolean>;
  /** After reloading the item: what was saved by others is now what is shown */
  seen: () => void;
}

interface Options {
  enabled?: boolean;
  myVersion?: number | undefined;
  /** False for someone who may look and not change: they are present and never ask for the lock */
  mayEdit?: boolean;
}

/**
 * Presence on one content item, or on one page type, collection or component: a heartbeat every ten seconds, and
 * a stream of what changes in between. Everything here is a courtesy. When any of it fails the editor goes on, and
 * a save is still checked against newer versions by the API.
 *
 * It ends when the editor goes away, when the tab is closed, and before the environment is switched.
 */
export function useEditingPresence(item: PresenceItem | null, options: Options = {}): EditingPresence {
  const enabled = options.enabled !== false;
  const [gone, setGone] = useState(false);
  const mayEdit = useRef(options.mayEdit !== false);
  useEffect(() => {
    mayEdit.current = options.mayEdit !== false;
  }, [options.mayEdit]);
  // Presence is of one environment: in another, this is another editor
  const environmentId = useOptionalTenant()?.currentEnvironment?.id ?? null;
  const [state, setState] = useState<PresenceState | null>(null);
  const [savedByOther, setSavedByOther] = useState<EditingPresence['savedByOther']>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const session = useRef<string>('');
  const base = useRef<string | null>(null);
  // Whether this editor asks for the lock: yes, until someone takes it over
  const wantsLock = useRef(true);
  const myVersion = useRef(options.myVersion);
  useEffect(() => {
    myVersion.current = options.myVersion;
  }, [options.myVersion]);
  const key = item ? itemKey(item) : null;
  const modelBase = item?.type === 'model' ? modelPresenceBase(item) : null;

  useEffect(() => {
    if (!key || !enabled) return;
    let alive = true;
    let streaming: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    session.current = newSession();
    wantsLock.current = true;
    base.current = modelBase;

    /** What the server says is so. A lock nobody holds is this editor's to ask for again. */
    const apply = (next: PresenceState) => {
      if (!next.lock && !wantsLock.current) {
        wantsLock.current = true;
        setNotice(null);
      }
      setState(next);
    };

    const follow = async () => {
      if (streaming || !base.current) return;
      const controller = new AbortController();
      streaming = controller;
      try {
        const response = await proxyFetch(`${base.current}stream/?session=${session.current}`, { credentials: 'include', signal: controller.signal });
        if (!response.ok || !response.body) return;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done || !alive) break;
          const read = readEvents(buffer + decoder.decode(value, { stream: true }));
          buffer = read.rest;
          for (const { event, data } of read.events) {
            if (event === 'state') apply(data as PresenceState);
            else if (event === 'saved') {
              const saved = data as { version: number; locale?: string; saved_by: { name: string } | null };
              // My own save comes back on the stream too: it is news only when it is newer than what I hold
              if (myVersion.current === undefined || saved.version > myVersion.current) setSavedByOther({ version: saved.version, locale: saved.locale, name: saved.saved_by?.name ?? null });
            } else if (event === 'lock') {
              const lock = data as { by: PresenceWho; you_lost_it: boolean };
              if (lock.you_lost_it) {
                wantsLock.current = false;
                setNotice(`${lock.by.name} took over editing from you.`);
              }
            }
          }
        }
      } catch {
        // The stream is a courtesy; the next heartbeat opens another
      } finally {
        if (streaming === controller) streaming = null;
      }
    };

    const beat = async () => {
      if (!alive) return;
      let next = 10_000;
      try {
        if (!base.current) {
          const found = await proxyFetch(`/api/cms/admin/content-items/?${key}`, { credentials: 'include' });
          const id = found.ok ? ((await found.json()) as { data?: Array<{ id: string }> }).data?.[0]?.id : undefined;
          if (!id) throw new Error('no such item');
          base.current = `/api/cms/content/${key.match(/type=([a-z_]+)/)![1]}/${encodeURIComponent(id)}/presence/`;
        }
        left = false;
        const response = await proxyFetch(base.current, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: session.current, editing: wantsLock.current && mayEdit.current }) });
        if (!alive) return;
        if (response.ok) {
          const got = (await response.json()) as { data: PresenceState };
          apply(got.data);
          setGone(false);
          next = Math.max(2, got.data.heartbeat_seconds) * 1000;
          void follow();
        } else {
          // The API's own "not found" for the thing (a route that is not there says so, and means nothing here)
          const refused = response.status === 404 ? ((await response.json().catch(() => null)) as { code?: string; message?: string } | null) : null;
          if (alive && refused?.code === 'NOT_FOUND' && refused.message !== 'Route not found') setGone(true);
          // Unavailable, or not mine to see: no banner, and a slower knock
          setState(null);
          next = 30_000;
        }
      } catch {
        if (alive) setState(null);
        next = 30_000;
      }
      if (alive) timer = setTimeout(() => void beat(), next);
    };
    void beat();

    /** Once per stay: a second "leave" (the tab closing after the environment was left) has nothing to say */
    const leave = () => {
      if (left || !base.current) return Promise.resolve();
      left = true;
      return proxyFetch(`${base.current}?session=${session.current}`, { method: 'DELETE', credentials: 'include', keepalive: true }).then(() => undefined, () => undefined);
    };
    // The tab is closed or goes elsewhere: nobody waits thirty seconds for a lock nobody holds. (A page that comes
    // back from the browser's cache sends its next heartbeat and is present again.)
    const onPageHide = () => void leave();
    window.addEventListener('pagehide', onPageHide);
    // The environment is about to be switched: leave this one while it can still be reached. Should the switch
    // not happen, the heartbeat is back in a few seconds.
    const stopLeaving = onLeavingEnvironment(async () => {
      clearTimeout(timer);
      streaming?.abort();
      await leave();
      if (alive) timer = setTimeout(() => void beat(), 5000);
    });

    return () => {
      alive = false;
      clearTimeout(timer);
      streaming?.abort();
      window.removeEventListener('pagehide', onPageHide);
      stopLeaving();
      void leave();
      setState(null);
      setSavedByOther(null);
      setNotice(null);
      setGone(false);
    };
  }, [key, enabled, modelBase, environmentId]);

  const takeOver = useCallback(async (): Promise<boolean> => {
    if (!base.current) return false;
    try {
      const response = await proxyFetch(`${base.current}take-over/`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: session.current }) });
      if (!response.ok) {
        const refused = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
        setNotice(refused.message ?? refused.error ?? 'You cannot take over editing here.');
        return false;
      }
      wantsLock.current = true;
      setNotice(null);
      setState(((await response.json()) as { data: PresenceState }).data);
      return true;
    } catch {
      setNotice('Taking over did not work. Try again in a moment.');
      return false;
    }
  }, []);

  const seen = useCallback(() => setSavedByOther(null), []);

  return { state, lockedBy: lockedByOther(state), savedByOther, gone, notice, takeOver, seen };
}
