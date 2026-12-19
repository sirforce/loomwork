'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, MessageSquare } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useSession } from '@/lib/auth-client';
import { useViewerAccess } from '@/lib/viewer-access';
import {
  NOTE_BODY_MAX,
  NOTE_TYPES,
  NOTE_TYPE_LABELS,
  anchorLabel,
  authorName,
  canDeleteNotes,
  canResolveNotes,
  canWriteNotes,
  contentNotesApi,
  type ContentNote,
  type Mentionable,
  type NoteField,
  type NoteItem,
  type NoteType,
} from '@/lib/content-notes';

const inputClass =
  'flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

interface Loaded {
  id: string | null;
  notes: ContentNote[];
  failed: boolean;
}

async function load(item: NoteItem): Promise<Loaded> {
  try {
    const id = await contentNotesApi.itemId(item);
    if (!id) return { id: null, notes: [], failed: false };
    return { id, notes: await contentNotesApi.list(item.type, id), failed: false };
  } catch {
    return { id: null, notes: [], failed: true };
  }
}

/** A checklist of the environment's members. Loaded when first opened. */
function MentionPicker({ idPrefix, chosen, onChange, self }: { idPrefix: string; chosen: string[]; onChange: (next: string[]) => void; self: string | null }) {
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<Mentionable[] | null>(null);
  const [failed, setFailed] = useState(false);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !people) {
      // Without oneself: nobody is mailed about their own note
      contentNotesApi.mentionable().then((all) => setPeople(all.filter((p) => p.email.toLowerCase() !== self)), () => setFailed(true));
    }
  };
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" size="sm" className="min-h-[44px]" aria-expanded={open} onClick={toggle}>
        Mention{chosen.length ? ` (${chosen.length})` : ''}
      </Button>
      {open && (
        <fieldset className="max-h-48 space-y-1 overflow-auto rounded-md border p-2">
          <legend className="px-1 text-xs text-muted-foreground">People in this environment. Each gets an email.</legend>
          {failed && <p className="text-sm text-muted-foreground">Could not load the members of this environment.</p>}
          {!people && !failed && <p className="text-sm text-muted-foreground">Loading</p>}
          {people?.length === 0 && <p className="text-sm text-muted-foreground">Nobody else is a member of this environment.</p>}
          {people?.map((person) => (
            <label key={person.email} htmlFor={`${idPrefix}-${person.email}`} className="flex min-h-[44px] items-center gap-2 text-sm">
              <input
                id={`${idPrefix}-${person.email}`}
                type="checkbox"
                className="h-4 w-4"
                checked={chosen.includes(person.email)}
                onChange={(e) => onChange(e.target.checked ? [...chosen, person.email] : chosen.filter((c) => c !== person.email))}
              />
              <span>
                {person.name ? `${person.name} ` : ''}
                <span className="text-muted-foreground">{person.email}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

interface Props {
  item: NoteItem;
  /** The fields a note can be put on, in the order the editor shows them */
  fields: NoteField[];
}

/**
 * The Review button of a content editor and the panel it opens (spec 071): notes on the item, replies, resolve.
 * A link with `?note=<id>` opens the panel on that note.
 */
export function ReviewPanel({ item, fields }: Props) {
  const access = useViewerAccess();
  const { data: session } = useSession();
  const me = session?.user?.email?.toLowerCase() ?? null;
  const myId = session?.user?.id ?? null;
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Loaded | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [status, setStatus] = useState<'open' | 'all'>('open');
  const [type, setType] = useState<NoteType | 'all'>('all');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The new note
  const [draftType, setDraftType] = useState<NoteType>('suggestion');
  const [draftAnchor, setDraftAnchor] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftMentions, setDraftMentions] = useState<string[]>([]);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyMentions, setReplyMentions] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ note: string; reply?: string; body: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // The note a link named is scrolled to once, when its row first appears (the dialog mounts it a moment later)
  const scrolledTo = useRef<string | null>(null);
  const focusedRow = useCallback(
    (row: HTMLLIElement | null) => {
      if (!row || !focus || scrolledTo.current === focus) return;
      scrolledTo.current = focus;
      row.scrollIntoView({ block: 'center' });
    },
    [focus]
  );
  const key = JSON.stringify(item);

  useEffect(() => {
    let current = true;
    void load(JSON.parse(key) as NoteItem).then((result) => {
      if (!current) return;
      setData(result);
      // A link from a mention mail names its note
      const wanted = new URLSearchParams(window.location.search).get('note');
      if (wanted && result.notes.some((n) => n.id === wanted)) {
        setFocus(wanted);
        setStatus('all');
        setOpen(true);
      }
    });
    return () => {
      current = false;
    };
  }, [key]);

  const notes = useMemo(() => data?.notes ?? [], [data]);
  const openNotes = notes.filter((n) => n.status === 'open');
  const bugs = openNotes.filter((n) => n.type === 'bug').length;
  const shown = notes.filter((n) => (status === 'all' || n.status === 'open' || n.id === focus) && (type === 'all' || n.type === type));
  const id = data?.id ?? null;

  const replace = useCallback((note: ContentNote) => setData((d) => (d ? { ...d, notes: d.notes.map((n) => (n.id === note.id ? note : n)) } : d)), []);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const mailNotice = (mail: string, count: number) => {
    if (!count) return;
    if (mail === 'not_configured') setNotice('Saved. No email was sent: this installation has no email set up.');
    else if (mail === 'limited') setNotice('Saved. Not everyone was emailed: the hourly limit for mention emails was reached.');
  };

  const add = () =>
    run(async () => {
      if (!id) return;
      const result = await contentNotesApi.create(item.type, id, {
        type: draftType,
        body: draftBody,
        ...(draftAnchor && { anchor: { field: draftAnchor } }),
        ...(draftMentions.length && { mentions: draftMentions }),
      });
      setData((d) => (d ? { ...d, notes: [result.data, ...d.notes] } : d));
      mailNotice(result.mail, draftMentions.length);
      setDraftBody('');
      setDraftMentions([]);
      setDraftAnchor('');
    });
  const reply = (noteId: string) =>
    run(async () => {
      if (!id) return;
      const result = await contentNotesApi.reply(item.type, id, noteId, { body: replyBody, ...(replyMentions.length && { mentions: replyMentions }) });
      replace(result.data);
      mailNotice(result.mail, replyMentions.length);
      setReplyTo(null);
      setReplyBody('');
      setReplyMentions([]);
    });
  const saveEdit = () =>
    run(async () => {
      if (!id || !editing) return;
      replace(editing.reply ? await contentNotesApi.updateReply(item.type, id, editing.note, editing.reply, editing.body) : await contentNotesApi.update(item.type, id, editing.note, { body: editing.body }));
      setEditing(null);
    });
  const setResolved = (note: ContentNote, resolved: boolean) =>
    run(async () => {
      if (!id) return;
      replace(resolved ? await contentNotesApi.resolve(item.type, id, note.id) : await contentNotesApi.reopen(item.type, id, note.id));
    });
  const removeReply = (noteId: string, replyId: string) =>
    run(async () => {
      if (!id) return;
      await contentNotesApi.removeReply(item.type, id, noteId, replyId);
      setData((d) => (d ? { ...d, notes: d.notes.map((n) => (n.id === noteId ? { ...n, replies: n.replies.filter((r) => r.id !== replyId) } : n)) } : d));
    });
  const remove = (noteId: string) =>
    run(async () => {
      if (!id) return;
      await contentNotesApi.remove(item.type, id, noteId);
      setData((d) => (d ? { ...d, notes: d.notes.filter((n) => n.id !== noteId) } : d));
      setConfirmDelete(null);
    });

  // By id, as the API decides it; by address only when the session has no id
  const mine = (author: { id?: string; email?: string }) => (myId ? author.id === myId : !!me && author.email?.toLowerCase() === me);
  const mayWrite = canWriteNotes(access);

  return (
    <>
      <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => setOpen(true)} aria-label={`Review notes: ${openNotes.length} open, ${bugs} open bugs`}>
        <MessageSquare className="mr-2 h-4 w-4" aria-hidden />
        Review
        {openNotes.length > 0 && <Badge variant="secondary" className="ml-2">{openNotes.length}</Badge>}
        {bugs > 0 && <Badge variant="destructive" className="ml-1">{bugs} {bugs === 1 ? 'bug' : 'bugs'}</Badge>}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Review notes</DialogTitle>
            <DialogDescription>Notes for the people working on this item. They are never part of the published content.</DialogDescription>
          </DialogHeader>

          {!data && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading
            </p>
          )}
          {data?.failed && <p className="text-sm text-muted-foreground">Could not load the notes.</p>}
          {data && !data.failed && !id && <p className="text-sm text-muted-foreground">Save this item first. Notes can be added once it exists.</p>}

          {id && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end gap-4">
                <div className="space-y-1">
                  <Label htmlFor="notes-status">Show</Label>
                  <select id="notes-status" className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as 'open' | 'all')}>
                    <option value="open">Open</option>
                    <option value="all">All</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="notes-type">Filter by type</Label>
                  <select id="notes-type" className={inputClass} value={type} onChange={(e) => setType(e.target.value as NoteType | 'all')}>
                    <option value="all">All types</option>
                    {NOTE_TYPES.map((t) => (
                      <option key={t} value={t}>{NOTE_TYPE_LABELS[t]}</option>
                    ))}
                  </select>
                </div>
              </div>

              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}

              {shown.length === 0 && <p className="text-sm text-muted-foreground">{notes.length === 0 ? 'No notes yet.' : 'No notes match.'}</p>}
              <ul className="space-y-4">
                {shown.map((note) => (
                  <li key={note.id} ref={note.id === focus ? focusedRow : undefined} data-note-id={note.id} className={`space-y-3 rounded-md border p-4 ${note.id === focus ? 'ring-2 ring-ring' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge variant={note.type === 'bug' ? 'destructive' : 'secondary'}>{NOTE_TYPE_LABELS[note.type] ?? note.type}</Badge>
                      {note.status === 'resolved' && <Badge variant="outline">Resolved</Badge>}
                      <span className="text-muted-foreground">{anchorLabel(note, fields)}</span>
                    </div>
                    {editing && editing.note === note.id && !editing.reply ? (
                      <div className="space-y-2">
                        <Label htmlFor={`edit-${note.id}`}>Edit note</Label>
                        <textarea id={`edit-${note.id}`} rows={3} maxLength={NOTE_BODY_MAX} className={inputClass} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
                        <div className="flex gap-2">
                          <Button type="button" size="sm" className="min-h-[44px]" disabled={busy || !editing.body.trim()} onClick={saveEdit}>Save</Button>
                          <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setEditing(null)}>Cancel</Button>
                        </div>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap break-words text-sm">{note.body}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {authorName(note.author)} · {when(note.created_at)}
                      {note.edited_at ? ' · edited' : ''}
                      {note.version ? ` · version ${note.version}${note.locale ? ` (${note.locale})` : ''}` : ''}
                      {note.mentions.length ? ` · mentioned ${note.mentions.join(', ')}` : ''}
                      {note.resolved_by ? ` · resolved by ${authorName(note.resolved_by)}` : ''}
                    </p>

                    {note.replies.length > 0 && (
                      <ul className="space-y-2 border-l pl-4">
                        {note.replies.map((r) => (
                          <li key={r.id} className="space-y-1">
                            {editing && editing.reply === r.id ? (
                              <div className="space-y-2">
                                <Label htmlFor={`edit-${r.id}`}>Edit reply</Label>
                                <textarea id={`edit-${r.id}`} rows={2} maxLength={NOTE_BODY_MAX} className={inputClass} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
                                <div className="flex gap-2">
                                  <Button type="button" size="sm" className="min-h-[44px]" disabled={busy || !editing.body.trim()} onClick={saveEdit}>Save</Button>
                                  <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setEditing(null)}>Cancel</Button>
                                </div>
                              </div>
                            ) : (
                              <p className="whitespace-pre-wrap break-words text-sm">{r.body}</p>
                            )}
                            <p className="text-xs text-muted-foreground">
                              {authorName(r.author)} · {when(r.created_at)}
                              {r.edited_at ? ' · edited' : ''}
                              {mine(r.author) && !editing && (
                                <Button type="button" size="sm" variant="ghost" className="ml-2 min-h-[44px]" onClick={() => setEditing({ note: note.id, reply: r.id, body: r.body })}>
                                  Edit reply
                                </Button>
                              )}
                              {canDeleteNotes(access) && (
                                <Button type="button" size="sm" variant="ghost" className="ml-2 min-h-[44px]" disabled={busy} onClick={() => removeReply(note.id, r.id)}>
                                  Delete reply
                                </Button>
                              )}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}

                    {replyTo === note.id && (
                      <div className="space-y-2">
                        <Label htmlFor={`reply-${note.id}`}>Reply</Label>
                        <textarea id={`reply-${note.id}`} rows={2} maxLength={NOTE_BODY_MAX} className={inputClass} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} />
                        <MentionPicker idPrefix={`reply-mention-${note.id}`} chosen={replyMentions} onChange={setReplyMentions} self={me} />
                        <div className="flex gap-2">
                          <Button type="button" size="sm" className="min-h-[44px]" disabled={busy || !replyBody.trim()} onClick={() => reply(note.id)}>Send reply</Button>
                          <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setReplyTo(null)}>Cancel</Button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {mayWrite && note.status === 'open' && replyTo !== note.id && (
                        <Button type="button" size="sm" variant="outline" className="min-h-[44px]" onClick={() => { setReplyTo(note.id); setReplyBody(''); setReplyMentions([]); }}>Reply</Button>
                      )}
                      {mine(note.author) && !editing && (
                        <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setEditing({ note: note.id, body: note.body })}>Edit</Button>
                      )}
                      {canResolveNotes(access) && (
                        <Button type="button" size="sm" variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => setResolved(note, note.status === 'open')}>
                          {note.status === 'open' ? 'Resolve' : 'Reopen'}
                        </Button>
                      )}
                      {canDeleteNotes(access) &&
                        (confirmDelete === note.id ? (
                          <>
                            <span className="self-center text-sm">Delete this note and its replies? This cannot be undone.</span>
                            <Button type="button" size="sm" variant="destructive" className="min-h-[44px]" disabled={busy} onClick={() => remove(note.id)}>Delete note</Button>
                            <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setConfirmDelete(null)}>Keep</Button>
                          </>
                        ) : (
                          <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setConfirmDelete(note.id)}>Delete</Button>
                        ))}
                    </div>
                  </li>
                ))}
              </ul>

              {mayWrite ? (
                <form
                  className="space-y-3 border-t pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void add();
                  }}
                >
                  <h3 className="text-sm font-medium">Add a note</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="note-type">Type</Label>
                      <select id="note-type" className={inputClass} value={draftType} onChange={(e) => setDraftType(e.target.value as NoteType)}>
                        {NOTE_TYPES.map((t) => (
                          <option key={t} value={t}>{NOTE_TYPE_LABELS[t]}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="note-anchor">About</Label>
                      <select id="note-anchor" className={inputClass} value={draftAnchor} onChange={(e) => setDraftAnchor(e.target.value)}>
                        <option value="">The whole item</option>
                        {fields.map((f) => (
                          <option key={f.path} value={f.path}>{f.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="note-body">Note</Label>
                    <textarea id="note-body" rows={3} maxLength={NOTE_BODY_MAX} className={inputClass} value={draftBody} onChange={(e) => setDraftBody(e.target.value)} />
                  </div>
                  <MentionPicker idPrefix="note-mention" chosen={draftMentions} onChange={setDraftMentions} self={me} />
                  <Button type="submit" className="min-h-[44px]" disabled={busy || !draftBody.trim()}>
                    {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                    Add note
                  </Button>
                </form>
              ) : (
                <p className="border-t pt-4 text-sm text-muted-foreground">This account can read notes but not add them.</p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
