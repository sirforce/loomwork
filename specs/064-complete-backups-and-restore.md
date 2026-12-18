# Spec 064: Complete backups, verification and careful restore

Status: decided 18 December 2026 (section 9); in progress, step 1 first (section 10). Extends spec 050 (export, backup, restore) and spec 058 §5 (nightly
backups).

## 1. Problem

A backup today is a content package. It holds page types, collections, authors, categories, tags, pages, posts,
collection items, media, redirects, forms and the site's SEO settings. It leaves out:

| Not in a backup today | Why it matters |
|---|---|
| Orders and their timelines | A restore after data loss loses every sale |
| Form submissions, their timelines and statistics | The same, for every enquiry |
| Payment provider settings (keys, webhook secrets, mode, enabled) | Checkout stops until someone re-enters them |
| Outgoing webhooks and their signing secrets | Sites stop revalidating; integrations stop |
| Environment settings: locales and default locale, form and retention settings | Restored content can point at locales that no longer exist |
| Version history (only the newest published and draft version of each item is kept) | History is gone after a restore |
| Content schedules | Scheduled publishing is forgotten |

There are also no checksums (a damaged or cut-off file is found only when the import fails half way), no
encryption (so personal data and secrets could not safely be put in a file), and Restore asks for one click.

## 2. Goals

1. A backup can hold everything an environment owns.
2. Every backup can be verified before anything is changed.
3. Sensitive data is encrypted with a password the person chooses. The password is never stored.
4. Restore replaces an environment only after a preview, a plain warning and a typed confirmation.
5. Restoring into a different environment is safe by default: nothing that belongs to the source environment
   alone is carried over unless the person asks for it, knowing the consequences.

Not goals: backing up the Admin UI's own data (people, invitations, API keys, tenant branding; see 9.4), or
point-in-time recovery of the database.

## 3. What a backup holds

Package format version 2. A reader accepts version 1 packages unchanged.

| Section | Contents | Class |
|---|---|---|
| `content` | Everything in a version 1 package, plus full version history and content schedules | Content |
| `settings` | Locales, default locale, form settings, retention settings, site settings | Settings |
| `integrations` | Outgoing webhooks without their secrets; payment providers' mode, enabled flag and non-secret fields | Settings |
| `personal` | Orders with timelines; form submissions with timelines and statistics | Personal data |
| `secrets` | Payment provider keys and webhook signing secrets; outgoing webhook signing secrets | Secrets |
| `media` | Files, as today | Content |

"Class" decides how a section is protected (section 5) and how it is restored (section 7).

Left out on purpose, and listed as such in the manifest: the audit log (9.3), delivery histories, rate-limit
counters, half-filled form drafts and preview links. None of these can be restored into a meaningful state.

## 4. Manifest and checksums

Every package starts with a manifest:

```json
{
  "format": "loomwork-package", "version": 2,
  "created_at": "2026-12-18T15:23:36Z",
  "source": { "tenant": "ember-and-oak", "environment": "production", "environment_id": "…", "installation_id": "…" },
  "sections": {
    "content":  { "items": 4211, "bytes": 1830042, "sha256": "…" },
    "personal": { "items": 93, "bytes": 51200, "sha256": "…", "encrypted": true },
    "secrets":  { "items": 4, "encrypted": true, "sha256": "…" }
  },
  "media": [{ "ref": "…", "bytes": 48213, "sha256": "…" }],
  "not_included": ["audit_log", "webhook_deliveries", "form_drafts", "preview_links"],
  "encryption": { "kdf": "scrypt", "n": 131072, "r": 8, "p": 1, "salt": "…", "cipher": "aes-256-gcm", "hint": "…" },
  "package_sha256": "…"
}
```

- A checksum is SHA-256 over the section's bytes as stored (for an encrypted section: the ciphertext, so it can be
  verified without the password). `package_sha256` covers the manifest's other fields and every section checksum.
- **Verify** is its own action, for a stored backup, a nightly backup or an uploaded file: it reads everything,
  recomputes every checksum and reports per section. It changes nothing.
- Preview and Restore verify first. A failure stops the restore and names the damaged section.
- A person may override a failed check for the undamaged sections only: the damaged section is skipped, never
  half-applied. The override is a separate confirmation and is recorded in the audit log.
- A checksum shows damage. It does not prove who made the file. For an encrypted section the cipher's own
  authentication does: a changed section fails to decrypt.

## 5. Encryption

- The person types a password and, optionally, a hint, when creating a backup or export that includes personal
  data or secrets. The password goes to the API with that one request, is used to derive a key, and is discarded.
  It is not stored, logged or put in the audit log. The hint is stored in the manifest in clear, and the form says
  so.
- Key: scrypt (N=2^17, r=8, p=1, random 16-byte salt per backup) to 32 bytes. Cipher: AES-256-GCM with a random
  12-byte nonce per section; the manifest's format, version and source are bound in as additional data. Node's
  built-in crypto provides all of it: no new dependency.
- The form says, before the backup is made: "If you lose this password, the encrypted parts of this backup cannot
  be recovered. Nobody, including the people who run this installation, can reset it." Creating the backup needs
  the password typed twice.
- Password rules: at least 12 characters, as for accounts.
- Restore asks for the password only when the package has encrypted sections and the person chose to restore
  them. A wrong password is reported as such, and nothing is changed. Without the password the unencrypted
  sections can still be restored; the encrypted ones are listed as skipped.
- Packages with no encrypted sections, including every version 1 package, restore as today.

## 6. Creating a backup

The form offers three levels:

| Level | Holds | Password |
|---|---|---|
| Content | `content`, `settings`, `integrations`, media | None |
| Content and personal data | The above and `personal` | Required |
| Everything | All sections | Required |

Personal data and secrets are never written unencrypted: the two upper levels cannot be chosen without a
password (decision 9.1).

Stored backups keep their manifest beside the data, so the list can show what each holds, whether it is
encrypted, its hint and when it was last verified.

## 7. Restore

### 7.1 The steps, always

1. **Verify** the package (section 4).
2. **Compare** source and target: same environment, another environment of the same tenant, or another tenant or
   installation.
3. **Preview**: a dry run that lists, per section, what would be created, updated, deleted and skipped, and why.
4. **Warn and confirm.** Restore in Replace mode deletes the target's content of every kind in the package. The
   dialog says what will be deleted, with counts, and that it cannot be undone except from another backup. The
   person types the environment's name to confirm. For Production the name of the tenant as well.
5. **Safety backup.** Before a Replace restore the target is backed up automatically (content level, kept seven
   days, labelled "Before restore of …"), so a mistaken restore can be reversed.
6. **Restore**, in one database transaction for everything but media files.
7. **Report**, and one audit entry naming the package, its checksum, the mode, what was skipped and any override.

Restores never send email, fire webhooks per item or charge anything. Sites are told to revalidate once at the end.

### 7.2 Same environment

Everything in the package can be restored, including personal data and secrets (with the password).

### 7.3 A different environment

This is where care is needed. Nothing that belongs to the source environment alone is carried over by default.
Every override is **per item**, never per section: the preview lists each provider key, each webhook and each
group of records with its own tick box, its own warning and its own line in the report and the audit entry.
Defaults:

| Section | Default | Why | Can the person override? |
|---|---|---|---|
| `content`, media | Restored | Content refers to other content by slug and key, so it moves cleanly (as today) | n/a |
| `settings` | Restored, except the site's base URL, which stays the target's | A site address belongs to the environment | No |
| `integrations`: outgoing webhooks | Restored switched off | Their URLs point at the source's sites; firing them from a copy would revalidate, or post to, the wrong site | Yes, per webhook |
| `integrations`: payment providers | Mode and non-secret fields restored; left disabled | A copy must not start taking payments by itself | Yes |
| `secrets`: provider webhook signing secrets | **Never restored** | Each environment has its own webhook address at the provider, and so its own signing secret. The source's secret cannot verify anything sent to the target | No |
| `secrets`: provider API keys | Skipped | The same key in two environments makes both act on one provider account; a live key in a test environment is worse | Yes, one key at a time (per provider and per field), each with a warning that names the provider and whether it is a live key; refused for a live key when the installation is test-only |
| `secrets`: outgoing webhook signing secrets | Skipped | The receiving site holds the source's secret; a copy should have its own | Yes, one webhook at a time |
| `personal`: orders | Skipped | They are the source's real transactions. Copied, they would show sales that never happened here and could collide with provider references | Yes, as a marked copy: every order flagged as imported, in test mode, and unable to be refunded or to trigger anything |
| `personal`: form submissions | Skipped | Personal data should not spread to more places than it must | Yes, with a notice that personal data is being copied |

After a cross-environment restore the report ends with a "To finish" list: which providers need keys, which
webhook addresses to register at each provider, which webhooks are switched off.

### 7.4 Another tenant or installation

As 7.3, and in addition `secrets` and `personal` cannot be restored at all, whatever is chosen: another
installation has a different key-encryption secret and, usually, a different owner of the data.

### 7.5 Granular restore

A backup can be restored item by item. The Admin UI lists what a backup holds one kind at a time (pages, posts,
collection items, media, forms), searched and filtered on the server and paged, because a complex environment has
thousands of items. Each item shows how it compares with the environment now: not here, different, or the same.
The person picks items (across kinds and pages, or everything that matches a filter), previews, and restores.

- Always a merge: nothing is deleted, a different item gets a new version, a missing one is created.
- Dependencies come along: page type, collection, author, categories, tags and the media the items show.
- Never part of it: settings, integrations, version history, personal data, secrets.
- No typed confirmation and no safety backup: nothing is replaced, and every change is one version back.

## 8. Nightly backups

Nightly backups run with nobody present, so nobody can type a password (decision 9.2).

- An owner sets a **backup password** once per tenant, with a hint, typed twice, behind the same warning as in
  section 5. From it the installation derives an X25519 key pair (scrypt, then the key pair from the 32 bytes).
  It stores the **public key**, the salt, the scrypt parameters and the hint. The password and the private key
  are discarded.
- Each night, for each environment, the personal data and secrets are encrypted to the public key: a fresh
  one-time key pair, a shared secret with the stored public key, HKDF to an AES-256-GCM key. The one-time public
  key goes in the manifest. Nothing that can decrypt is kept anywhere.
- Restoring those sections asks for the password, derives the private key again and decrypts. A wrong password
  fails cleanly.
- Until a backup password is set, nightly backups hold content, settings and integrations only, and the Backups
  page says so beside each one.
- Changing the password applies to backups made from then on. Older backups keep needing the password they were
  made with; each manifest carries the hint and a short fingerprint of the public key it was made for, so the
  page can say which password a backup needs.

## 9. Decisions (18 December 2026)

| # | Question | Decision |
|---|---|---|
| 9.1 | May personal data be written without encryption? | **No.** Orders and form submissions are written only with a password. Content-only backups stay unencrypted |
| 9.2 | What do nightly backups hold? | **Everything, encrypted to a key** derived from a backup password the owner sets once; only the public key is stored (section 8) |
| 9.3 | Provider API keys when restoring into another environment | **Skipped, with opt-in per item**: granular control, one key at a time (section 7.3) |
| 9.4 | Orders when restoring into another environment | **Skipped, with an opt-in marked copy**: imported, test mode, cannot be refunded or trigger anything |

Assumed unless changed:

- **The audit log is not in backups.** It is the record of what happened, including the restore itself; putting
  an older copy back would rewrite it. It keeps its own CSV export and retention.
- **People, API keys and tenant branding are out of scope.** They live in the Admin UI's database and belong to
  the tenant, not to one environment, and API keys are stored hashed and cannot be exported. The manifest says
  so, and the restore report reminds the person that API keys must be issued again on a fresh installation. A
  "tenant export" would be its own spec.

## 10. Order of work

1. **Done 18 December.** Format version 2, manifest and checksums; Verify; reading version 1 (no behaviour
   change for existing files). The manifest's sections are the content kinds (`pages`, `posts`, …) and `site`,
   so a damaged kind is named and skipped by itself.
2. **Done 18 December.** Settings, integrations, version history and schedules in backups; the restore steps of 7.1 with the typed
   confirmation and the safety backup.
   Decided while building, where the code differs from the tables above:
   - Version history is restored only into the environment it came from. A copy starts from the latest versions.
   - Into another environment, the target's own webhooks and payment providers are left untouched (not replaced by
     switched-off copies of the source's): the source's webhooks are added switched off beside them.
   - A webhook recreated in its own environment comes back switched off when it had a signing secret, since the
     package does not hold it. Step 3 restores the secret from an encrypted backup.
   - A restore never shortens a retention period and never changes audit log retention (a tenant setting).
   - A same-environment Replace restore keeps collection item numbers.
   - "Another tenant or installation" is not yet told apart from "another environment" (both are `other`); step 3
     needs that distinction for secrets and personal data.
3. **Part one done 18 December:** encryption with a backup password; `personal` and `secrets` sections; restore
   into the environment they came from; always skipped anywhere else. The safety backup of such a restore is
   encrypted with the same password.
   **Part two done 18 December:** the per-item opt-ins of 7.3 between environments of one tenant, and 7.4.
   - A sibling is a package whose manifest names this installation (a fingerprint of the key-encryption secret)
     and the tenant the target belongs to. The Admin UI vouches for an environment's tenant with a signed header
     and the API remembers it; an environment whose tenant is not known is treated as another tenant.
   - Choices travel as `opt_in` and are listed by the preview as `options`. They apply to a Replace restore only.
   - Provider keys: one field at a time, merged into the target's own settings, the provider left off; "payment
     providers: mode and non-secret fields restored" from the table is not done, because no provider has a
     non-secret field worth copying without its key.
   - Orders and submissions are added beside the target's own (never replacing them) and never copied twice.
   - Addresses are checked so none is in use twice: an outgoing webhook is not switched on while a sibling
     environment still calls the same address, and Stripe is asked whether it has the environment's own webhook
     address before Stripe can be switched on (and after a key is copied). Only Stripe can be asked so far.
   - In the Admin UI the choices are on the Import card: stored and nightly backups always belong to the
     environment that shows them.
4. **Done 18 December.** Nightly backups encrypted to the backup password's public key (section 8). The public
   key is kept in the tenant's settings and on each environment's organization. An environment added later gets
   the key when the password is next set (not yet pushed at provisioning).
5. **Done 18 December (added on request): granular restore, section 7.5.** Browse a backup item by item, compared
   with the environment now, and restore picked items as a merge.

Each step ships with tests first, database tests on `_test` databases only, entries in the audit route map, and
the developer guide's Backups page.
