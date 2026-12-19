# Spec 076: Stale-draft protection, editing presence and edit locks

Item 11 of the 065 handoff.

## Why

Two people open the same page. Each edits a different paragraph. The second to save wins, and the first one's
work is gone without a word. Three things stop that, in this order of importance:

1. **Stale-draft protection.** A save says which version it started from. If someone saved in between, the save
   is refused with who and when, and the editor shows the differences. It needs no live connection.
2. **Presence.** People in an item's editor see who else is there.
3. **A soft edit lock.** The first editor holds it; others read until they take over.

2 and 3 are a convenience. 1 is the protection, and it holds when 2 and 3 are unavailable.

## 1. Stale-draft protection

### Versions say who saved them

`PageVersion`, `PostVersion` and `CollectionItemVersion` get a nullable `savedBy` (a stored actor: a person's id
and email, a key's id and label, or `system`). Every version written from a request or a job records it.
Versions from before this have none. Additive migration, no data changed.

### Reads

A single-item read **in preview** (page, post, collection item, doc page) carries:

- `version`: the number of the newest version of the text shown (in that locale),
- `version_saved_at`, and `version_saved_by` (`{ type, name }`: a person's email, a key's label; `null` when it
  is not recorded).

On collection items these are under `meta`, like the item's other facts. On a doc page `version` already means
the documentation's version, so there they are `text_version`, `text_saved_at` and `text_saved_by` (and the
pages list of a version carries `text_version`).

### Writes

`PATCH` and `PUT` on a page, a post, a collection item and a doc page accept **`base_version`**: the `version`
the caller read before editing.

- The newest version in the locale being written is compared with it. If they differ, nothing is written and the
  answer is **409 `STALE_DRAFT`** with `details`: `current_version`, `saved_at`, `saved_by`, and
  `changed_fields` (the names of the fields that differ between the base and the current text; names only).
- The compare and the write cannot be separated by another save: version numbers are unique per item and
  locale, so of two saves from the same base exactly one is written and the other gets the 409.
- A write of several locales at once takes `base_version` as a map (`{ "en": 4, "de": 2 }`); a locale left out is
  not checked.
- A successful save answers with `version`: the newest number after it (unchanged when nothing changed).
- **Decision (agent):** `base_version` is optional. Making it required would break every existing caller of the
  write routes (the clients, importers, hooks), which the handoff forbids without asking. The Admin UI always
  sends it, on autosave too, so nothing a person does there overwrites silently. A caller that leaves it out is
  saying "write over whatever is there", as before.
- Without `base_version`, two saves at the same instant used to fail one of them with a 500 (the unique version
  number). That save is now tried again on top of the other.
- A save that changes no text (visitor access only, a move, a rename) writes no version and is not checked.

### In the Admin UI

The page, post and collection item editors send `base_version` with every save. On a 409 the editor stops
autosaving and says: *"Ada Lovelace saved this page at 14:02 while you were editing."* **Review the differences**
lists the fields that differ, theirs beside yours. Then one of:

- **Keep mine**: save again, on top of theirs (their version stays in the history).
- **Use theirs**: load theirs; my unsaved changes are dropped.
- Close the dialog and keep editing; nothing is saved until one of the two is chosen.

### Nothing is written by a refused save

The check comes before every write of the save, and the item's own row (status, published date, address,
visitor access, a post's author) is changed only after its versions are in. A save that is refused as stale, or
that loses the race for its version number and is then refused, leaves the item exactly as it was: not
unpublished, not renamed, not restricted, no version marked superseded.

## 2. Presence

Presence lives in the API (it has Valkey, and the API is where a key can use it). The Admin UI's proxy passes the
routes through like any other, with the signed identity of the person.

| Route | Role | |
|---|---|---|
| `POST /v2/content/{type}/{id}/presence/` | Viewer | Heartbeat. Body: `session` (8 to 64 of `A-Za-z0-9_-`, made by the client), `editing` (boolean). Answers with the state. |
| `GET /v2/content/{type}/{id}/presence/` | Viewer | The state. |
| `GET /v2/content/{type}/{id}/presence/stream/?session=` | Viewer | Server-sent events for a session that is present. |
| `DELETE /v2/content/{type}/{id}/presence/?session=` | Viewer | Leave. |
| `POST /v2/content/{type}/{id}/presence/take-over/` | Editor | Take the edit lock. Body: `session`. |

`type` is `page`, `post` or `collection_item`. The item is looked up in the caller's environment first: an item of
another environment is not found, on every one of these routes.

**State:** `{ present: [{ who: { type, id, name }, you, editing, since }], lock: { who, you, since } | null,
heartbeat_seconds: 10, ttl_seconds: 30 }`. `you` marks the caller's own session. Sessions are not listed by their
ids: a session id is what lets its owner heartbeat, and is nobody else's to know.

- A heartbeat keeps a session present for 30 seconds. Clients send one every 10.
- Entries are in Valkey, one hash per item with a key made of **organization (which is one tenant's one
  environment), type and item id**, and expire by themselves. Changes are published on a channel of the same
  name, so every API instance tells its own streams.
- A session belongs to who made it: a heartbeat, a stream or a leave for a session by anyone else is refused.
- **The stream** sends `state` on connect and after every change, `saved` when someone saves the item (version,
  who; this is how an open editor learns its text is stale before it tries to save), `lock` when the lock is
  taken over, and `closed` before the server ends it.
- **Authorization is checked on connect and on every heartbeat.** The Admin UI signs the person's current role
  on each request, and refuses the request when they are no longer a member. So: a removed member's heartbeats
  stop, their session expires within the TTL and the API ends their stream; a person whose role changed sends a
  heartbeat with the new role, and the API ends the stream that was opened with the old one (the client
  connects again with what it may do now). The Admin UI's proxy also re-checks membership while it relays a
  stream and ends it itself.
- Limits: 20 sessions per item, 30 minutes per stream (the client reconnects), 5 streams per session.
- When Valkey cannot be reached these routes answer **503 `PRESENCE_UNAVAILABLE`**. Editing goes on without
  them, and the 409 still protects saves.

## 3. Edit lock

- A heartbeat with `editing: true` from an Editor or above takes the lock when nobody holds it, and renews it
  when the caller's session holds it. It expires with the heartbeat (30 seconds).
- Others see **"Ada Lovelace is editing this page"** and a read-only editor. A Viewer's `editing` is ignored.
- **Take over** (Editors and above): the lock moves to the caller, the previous holder's stream gets `lock` with
  who took it and their editor turns read-only, and the action is audited (`content.lock.taken_over`, with the
  item and the previous holder).
- The lock is **soft**: the API does not refuse a save from someone who does not hold it (a script with a key
  has no editor to make read-only). What protects text is `base_version`.
- **Decision (agent):** one lock per item, not per locale. Two people translating different locales of one item
  will see each other and can take over back and forth; their saves do not conflict, because versions are per
  locale.

## Admin UI

`useEditingPresence(type, id)` (heartbeat, stream, state) and `EditingBanner` in the three editors. With the
stream down the banner is absent and the editor works; the hook retries quietly.

## API coverage

| Capability | With a key |
|---|---|
| Read an item's version and who saved it | `GET` the item with `preview=1` |
| Save without overwriting | `PATCH` / `PUT` with `base_version`; `409 STALE_DRAFT` |
| Be present, see who is, hold and renew the lock | `POST …/presence/` |
| Follow changes live | `GET …/presence/stream/` |
| Leave | `DELETE …/presence/` |
| Take over | `POST …/presence/take-over/` |

A key with no person is one actor (the key); two scripts with one key are two sessions of it.

## Export, import, backups

- **Decision (agent):** who saved a version does not travel in packages or backups. It names a person, and
  people are personal data that packages carry only in the sealed personal section (as with who wrote a review
  note). Restored versions show no name.
- Presence and locks are not data: nothing to export.

## Independent review

A separate agent that did not write the code reviewed the change before commit. Tenant isolation, session
ownership, roles and the atomic compare-and-insert were found sound. Its findings, fixed before commit unless
listed as a limit:

- **High.** On pages and collection items the item's row was updated before the check, so a stale Unpublish
  took the page off the site and then answered 409 (and likewise Publish, a rename, an access change). The row
  is now changed after the versions are written, in all three services, with tests that a refused save changes
  nothing.
- **Medium.** A save that lost the race left the old live version marked superseded (now marked after the
  insert). A doc page's preview read lost its `version` object to the text's version number (now
  `text_version`). Preview reads chose the newest version by time, the check by number (now both by number).
  Read-only mode disabled the tabs and did not reach the rich text editor or Delete (now the fields of each tab
  are read-only, the rich text editor too, Delete is off, and the tabs open). A waiting conflict was cleared only
  by the dialog (now also by loading the newest and by any successful save). The Valkey store had no test (now
  `presence-valkey.db.test.ts`, with two instances).
- **Low, fixed.** A failed subscribe left its listener behind; a client that left while its stream was being
  set up kept a slot; streams re-sent an unchanged state every five seconds; a failed take-over said nothing;
  an autosave could conflict with the editor's own Publish (saves now go one at a time); the docs save did not
  answer with a version; the relayed stream lacked the sandbox header of other proxied answers.

### Known limits

- A write of several locales at once that loses the race in its second locale has written its first; the
  answer is 409 and the caller reads again. (Single-locale writes, which is every save the Admin UI makes, leave
  nothing.)
- The `saved` event comes from saves through the content routes. A restore, a scheduled or workflow publish and
  a save through the docs route send none; the next save from an open editor is still checked.
- The editor compares a `saved` event's version with its own without looking at the locale; an editor open on
  one language can be told of a save in another.
- Two first heartbeats at the same instant can pass the limit of 20 sessions by one.
- Deleting an item is not checked against `base_version`.

## Tests

- Stale: 409 on an older base for each kind and for doc pages; two saves from one base at once (exactly one
  written); several locales; no base (as before, and no 500 under a race); what the 409 says and that it holds
  no field values; `version` on reads and after saves.
- Presence: heartbeat, expiry, leave, state, the limits, a session used by someone else, Valkey down (503, and
  saves still work), another environment's item, the authorization matrix.
- Lock: first editor, renew, expiry, Viewer cannot hold, take over (audit, event), take over by a Viewer refused.
- Stream: state on connect, events across two API instances' worth of subscribers, a role change closing it,
  expiry closing it.
- Admin: the conflict dialog and its two choices, the banner, read-only, the proxy relaying a stream and ending
  it when membership ends.
- Browser (two people): presence, lock, take over, 409 on a stale save.
