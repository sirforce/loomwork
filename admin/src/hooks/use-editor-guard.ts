'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SaveResult } from '@/lib/cms-api';
import { fieldDifferences, staleFrom, type FieldDifference, type StaleDraft } from '@/lib/stale-draft';
import type { PresenceItem } from '@/lib/editing-presence';
import { useEditingPresence, type EditingPresence } from '@/hooks/use-editing-presence';

interface Options {
  /** The item open in the editor; null until its address is known */
  item: PresenceItem | null;
  /** "page", "post", "item" */
  what: string;
  /** The fields and their labels, in the order to show differences in */
  labels: () => ReadonlyArray<{ key: string; label: string }>;
  /** What is in the editor now, by field */
  mine: () => Record<string, unknown>;
  /** What is saved now, by field (a fresh read) */
  theirs: () => Promise<Record<string, unknown>>;
  /** Save what is in the editor as a draft (through `save`) */
  saveMine: () => Promise<void>;
  /** Load what is saved, dropping what is unsaved here */
  reload: () => Promise<void>;
}

export interface EditorGuard {
  what: string;
  presence: EditingPresence;
  /** Someone else is editing: this editor shows and does not save */
  readOnly: boolean;
  /** Nothing should be saved by itself just now (a conflict is waiting for a choice, or someone else is editing) */
  blocked: boolean;
  /** A read told us which version is shown */
  loaded: (version: number | undefined) => void;
  /** Runs a save with the version it started from; a refusal because of a newer version opens the dialog */
  save: (write: (baseVersion: number | undefined) => Promise<SaveResult | void>) => Promise<void>;
  stale: StaleDraft | null;
  dialogOpen: boolean;
  differences: FieldDifference[] | null;
  busy: boolean;
  keepMine: () => Promise<void>;
  useTheirs: () => Promise<void>;
  closeDialog: () => void;
  openDialog: () => void;
  reload: () => Promise<void>;
}

/**
 * What every content editor does about other people (spec 076): names the version each save started from,
 * handles the refusal of a stale save, and shows who else is here.
 */
export function useEditorGuard(options: Options): EditorGuard {
  const base = useRef<number | undefined>(undefined);
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [stale, setStale] = useState<StaleDraft | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [differences, setDifferences] = useState<FieldDifference[] | null>(null);
  const [busy, setBusy] = useState(false);
  // The newest callbacks, for work that finishes after a render
  const opts = useRef(options);
  useEffect(() => {
    opts.current = options;
  });
  const presence = useEditingPresence(options.item, { myVersion: version });

  const loaded = useCallback((next: number | undefined) => {
    base.current = next;
    setVersion(next);
  }, []);

  // One save at a time: an autosave that fires while Publish is on its way would otherwise start from the same
  // version and be refused because of this editor's own save
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const save = useCallback(async (write: (baseVersion: number | undefined) => Promise<SaveResult | void>) => {
    const turn = queue.current.catch(() => undefined).then(() => write(base.current));
    queue.current = turn;
    try {
      const result = await turn;
      if (result && typeof result.version === 'number') loaded(result.version);
      // What was refused before has been dealt with by this save
      setStale(null);
      setDialogOpen(false);
    } catch (error) {
      const refused = staleFrom(error);
      if (!refused) throw error;
      setStale(refused);
      setDialogOpen(true);
      setDifferences(null);
      opts.current.theirs().then(
        (theirs) => setDifferences(fieldDifferences(opts.current.mine(), theirs, opts.current.labels())),
        () => setDifferences([])
      );
      throw error;
    }
  }, [loaded]);

  const keepMine = useCallback(async () => {
    if (!stale) return;
    setBusy(true);
    try {
      // On top of theirs (or of something newer still that was loaded since): their version stays in the history
      base.current = Math.max(base.current ?? 0, stale.currentVersion);
      await opts.current.saveMine();
      setStale(null);
      setDialogOpen(false);
      presence.seen();
    } catch {
      // Stale again (someone saved once more): `save` has opened the dialog with the new facts
    } finally {
      setBusy(false);
    }
  }, [stale, presence]);

  const reload = useCallback(async () => {
    await opts.current.reload();
    // What is saved is what is shown now: no choice is waiting any more
    setStale(null);
    setDialogOpen(false);
    presence.seen();
  }, [presence]);

  const useTheirs = useCallback(async () => {
    setBusy(true);
    try {
      await reload();
      setStale(null);
      setDialogOpen(false);
    } finally {
      setBusy(false);
    }
  }, [reload]);

  const readOnly = presence.lockedBy !== null;
  // News of a save is news only while it is newer than what this editor holds
  const savedByOther = presence.savedByOther && presence.savedByOther.version > (version ?? 0) ? presence.savedByOther : null;
  return {
    what: options.what,
    presence: { ...presence, savedByOther },
    readOnly,
    blocked: readOnly || stale !== null,
    loaded,
    save,
    stale,
    dialogOpen,
    differences,
    busy,
    keepMine,
    useTheirs,
    closeDialog: () => setDialogOpen(false),
    openDialog: () => setDialogOpen(true),
    reload,
  };
}
