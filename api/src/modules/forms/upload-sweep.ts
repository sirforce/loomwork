/**
 * The life of a form upload (spec 082): what removes a file nothing uses, expires the files of old responses,
 * and brings the records and the storage back in line.
 *
 * Whether a file is in use is read from the answers of the form's responses and drafts each time (a response
 * that was sent back to its respondent has both). Nothing keeps a count that could go wrong.
 *
 * Every removal is the object first, then its record: a failure in between leaves the record, and the next run
 * finishes it. A run removes at most `limit` things per environment and says when it stopped early. One sweep
 * per environment at a time. What is logged and audited is counts, never the name of a file or of a person.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { getStorageDriver, type StorageDriver } from '../../shared/storage/index.js';
import { retentionOf } from '../retention/retention.service.js';
import { parseUploadKey, typeOfName, uploadKey, uploadsPrefix } from './uploads.js';

export const DEFAULT_GRACE_HOURS = 24;
export const DEFAULT_SWEEP_LIMIT = 500;
export const MAX_SWEEP_LIMIT = 5000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const PAGE = 500;
/** How long one environment's sweep may hold its turn */
const LOCK_MS = 15 * 60_000;

/** The grace time in force: `FORM_UPLOAD_GRACE_HOURS`, at least one hour, 24 when it is not set or not a number. */
export function graceHours(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.FORM_UPLOAD_GRACE_HOURS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_GRACE_HOURS;
}

export interface SweepOptions {
  /** Report what would be done and change nothing. */
  dryRun?: boolean;
  now?: Date;
  /** The most removals in this run (objects, records, expiries together). */
  limit?: number;
  graceHours?: number;
}

export interface SweepCount {
  count: number;
  bytes: number;
}

export interface SweepResult {
  dry_run: boolean;
  /** Uploads no response or draft uses, older than the grace time: object and record removed. */
  unused_deleted: SweepCount;
  /** Files of responses older than `retention.form_uploads_days`: removed, the answer kept and marked `expired`. */
  expired: SweepCount;
  /** Objects in storage with no record, not in use, older than the grace time: removed. */
  objects_without_record_deleted: SweepCount;
  /** Objects in storage with no record that a response or draft uses: given a record. */
  objects_without_record_adopted: SweepCount;
  /** Records whose object is not in storage: removed. */
  records_without_object_removed: SweepCount;
  /** Answers of responses whose file is not in storage: marked `missing`. */
  answers_marked_missing: number;
  /** Removals that failed and are left for the next run. */
  failed: number;
  /** The limit was reached: there is more to do. */
  stopped_early: boolean;
  /** Nothing was looked at: `no_storage` (none configured), `busy` (another sweep of this environment is running). */
  skipped?: 'no_storage' | 'busy';
}

const zero = (): SweepCount => ({ count: 0, bytes: 0 });
const emptyResult = (dryRun: boolean): SweepResult => ({
  dry_run: dryRun,
  unused_deleted: zero(),
  expired: zero(),
  objects_without_record_deleted: zero(),
  objects_without_record_adopted: zero(),
  records_without_object_removed: zero(),
  answers_marked_missing: 0,
  failed: 0,
  stopped_early: false,
});

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const UPLOAD_ID = /^[0-9a-f-]{36}$/;

export interface FileAnswer {
  field: string;
  id: string;
  name: string;
  size: number;
  /** False once the file was expired or found missing: the answer no longer holds a file. */
  live: boolean;
}

/** The file answers among a response's or a draft's answers (a file field's answer is the upload's object). */
export function fileAnswers(answers: unknown): FileAnswer[] {
  if (!isObj(answers)) return [];
  const out: FileAnswer[] = [];
  for (const [field, v] of Object.entries(answers)) {
    if (!isObj(v) || typeof v.id !== 'string' || !UPLOAD_ID.test(v.id) || typeof v.name !== 'string' || !v.name || v.name.includes('/')) continue;
    out.push({ field, id: v.id, name: v.name, size: typeof v.size === 'number' && Number.isFinite(v.size) ? v.size : 0, live: v.expired !== true && v.missing !== true });
  }
  return out;
}

function isMissing(error: unknown): boolean {
  const e = error as { name?: string; code?: string; statusCode?: number; $metadata?: { httpStatusCode?: number } } | null;
  return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.code === 'BlobNotFound' || e?.statusCode === 404 || e?.$metadata?.httpStatusCode === 404;
}

/** Whether the object is there: true, false, or null when storage could not say. */
async function exists(driver: StorageDriver, key: string): Promise<boolean | null> {
  try {
    await driver.head(key);
    return true;
  } catch (error) {
    return isMissing(error) ? false : null;
  }
}

interface Holder {
  submissionId: string;
  formId: string;
  createdAt: Date;
  updatedAt: Date;
  file: FileAnswer;
}

interface Use {
  /** Upload ids in use, per form: by a response or by a draft */
  byForm: Map<string, Set<string>>;
  /** Where an upload id is an answer of a response (for marking it expired or missing) */
  holders: Holder[];
}

/**
 * Every upload an environment's responses and drafts hold, read once (paged). `formIds` narrows it to some
 * forms (the prompt deletes of 2.4).
 */
export async function uploadsInUse(organizationId: string, formIds?: string[]): Promise<Use> {
  const byForm = new Map<string, Set<string>>();
  const holders: Holder[] = [];
  const use = (formId: string, id: string) => {
    let set = byForm.get(formId);
    if (!set) byForm.set(formId, (set = new Set()));
    set.add(id);
  };
  for (let cursor: string | undefined; ; ) {
    const rows = await prisma.formSubmission.findMany({
      where: { organizationId, formId: formIds ? { in: formIds } : { not: null } },
      select: { id: true, formId: true, answers: true, createdAt: true, updatedAt: true },
      orderBy: { id: 'asc' },
      take: PAGE,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
    for (const row of rows) {
      for (const file of fileAnswers(row.answers)) {
        if (!file.live) continue;
        use(row.formId!, file.id);
        holders.push({ submissionId: row.id, formId: row.formId!, createdAt: row.createdAt, updatedAt: row.updatedAt, file });
      }
    }
    if (rows.length < PAGE) break;
    cursor = rows[rows.length - 1]!.id;
  }
  for (let cursor: string | undefined; ; ) {
    const rows = await prisma.formDraft.findMany({
      where: { form: { organizationId }, ...(formIds && { formId: { in: formIds } }) },
      select: { id: true, formId: true, answers: true },
      orderBy: { id: 'asc' },
      take: PAGE,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
    for (const row of rows) for (const file of fileAnswers(row.answers)) if (file.live) use(row.formId, file.id);
    if (rows.length < PAGE) break;
    cursor = rows[rows.length - 1]!.id;
  }
  return { byForm, holders };
}

/**
 * Change a response's file answer in place, and only if it still holds this upload: the answer keeps its name,
 * type and size, loses its address and gains the mark. One statement, so a response that is being sent again
 * at the same moment is not overwritten.
 */
async function markAnswer(submissionId: string, file: FileAnswer, mark: 'expired' | 'missing'): Promise<boolean> {
  const next = { id: file.id, name: file.name, type: typeOfName(file.name) ?? 'application/octet-stream', size: file.size, [mark]: true };
  const changed = await prisma.$executeRaw`
    update "FormSubmission"
    set answers = jsonb_set(answers, array[${file.field}]::text[], ${JSON.stringify(next)}::jsonb)
    where id = ${submissionId} and answers -> ${file.field} ->> 'id' = ${file.id}`;
  return changed > 0;
}

/**
 * Remove these uploads now, where that can be done (spec 082, 2.4): object first, then the record. Never throws
 * and never fails what called it: what is left is the sweep's. Returns how many objects were removed.
 */
export async function removeUploadsNow(organizationId: string, uploads: Array<{ formId: string; id: string; name: string }>): Promise<number> {
  const driver = getStorageDriver();
  if (!driver || uploads.length === 0) return 0;
  let removed = 0;
  for (const u of uploads) {
    try {
      const record = await prisma.formUpload.findFirst({ where: { id: u.id, organizationId }, select: { storageKey: true } });
      await driver.delete(record?.storageKey ?? uploadKey(organizationId, u.formId, u.id, u.name));
      removed++;
      await prisma.formUpload.deleteMany({ where: { id: u.id, organizationId } });
    } catch {
      // Storage or the database said no: the record (or the object) stays, and the sweep comes back for it
    }
  }
  return removed;
}

/** Remove every recorded file of a form that was deleted (2.4). Files from before the records are the sweep's. */
export async function removeFormUploadsNow(organizationId: string, formId: string): Promise<number> {
  try {
    const records = await prisma.formUpload.findMany({ where: { organizationId, formId }, select: { id: true, name: true }, take: MAX_SWEEP_LIMIT });
    return await removeUploadsNow(organizationId, records.map((r) => ({ formId, id: r.id, name: r.name })));
  } catch {
    return 0;
  }
}

async function run(organizationId: string, driver: StorageDriver, options: Required<Pick<SweepOptions, 'dryRun' | 'now' | 'limit' | 'graceHours'>>): Promise<SweepResult> {
  const { dryRun, now } = options;
  const result = emptyResult(dryRun);
  const graceCutoff = new Date(now.getTime() - options.graceHours * HOUR);
  let budget = options.limit;
  const spend = (): boolean => {
    if (budget <= 0) {
      result.stopped_early = true;
      return false;
    }
    budget--;
    return true;
  };

  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { settings: true } });
  if (!org) return result;
  const use = await uploadsInUse(organizationId);
  const inUse = (formId: string, id: string) => use.byForm.get(formId)?.has(id) === true;

  /** Object, then record. True when both are gone (or would be, in a dry run). */
  const remove = async (key: string, id: string | null): Promise<boolean> => {
    if (dryRun) return true;
    try {
      await driver.delete(key);
      if (id) await prisma.formUpload.deleteMany({ where: { id, organizationId } });
      return true;
    } catch {
      result.failed++;
      return false;
    }
  };

  // 1. Unused uploads: recorded, older than the grace time, held by no response and no draft
  for (let cursor: string | undefined; !result.stopped_early; ) {
    const records = await prisma.formUpload.findMany({
      where: { organizationId, createdAt: { lt: graceCutoff } },
      orderBy: { id: 'asc' },
      take: PAGE,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
    for (const record of records) {
      if (inUse(record.formId, record.id)) continue;
      if (!spend()) break;
      if (await remove(record.storageKey, record.id)) {
        result.unused_deleted.count++;
        result.unused_deleted.bytes += record.size;
      }
    }
    if (records.length < PAGE) break;
    cursor = records[records.length - 1]!.id;
  }

  // 2. Expired files: the response stays, its file goes, the answer says so
  const expireDays = retentionOf(org.settings).form_uploads_days;
  const expiredIds = new Set<string>();
  if (expireDays) {
    const cutoff = new Date(now.getTime() - expireDays * DAY);
    for (const holder of use.holders) {
      if (result.stopped_early) break;
      if (holder.createdAt >= cutoff) continue;
      if (!spend()) break;
      const key = uploadKey(organizationId, holder.formId, holder.file.id, holder.file.name);
      if (!(await remove(key, holder.file.id))) continue;
      if (!dryRun) {
        try {
          await markAnswer(holder.submissionId, holder.file, 'expired');
        } catch {
          // The file is gone and the answer still points at it: the next run finds the answer and marks it
          // expired (it is not taken for a missing file further down)
          expiredIds.add(holder.file.id);
          result.failed++;
          continue;
        }
      }
      expiredIds.add(holder.file.id);
      result.expired.count++;
      result.expired.bytes += holder.file.size;
    }
  }

  // 3. What storage holds under this environment's prefix, against the records
  const seen = new Set<string>();
  let listed = true;
  try {
    for (let cursor: string | undefined; ; ) {
      const page = await driver.list(uploadsPrefix(organizationId), cursor, 1000);
      const keys = page.objects.map((o) => o.key);
      const recorded = new Set(keys.length ? (await prisma.formUpload.findMany({ where: { organizationId, storageKey: { in: keys } }, select: { storageKey: true } })).map((r) => r.storageKey) : []);
      for (const object of page.objects) {
        seen.add(object.key);
        if (recorded.has(object.key) || result.stopped_early) continue;
        const parts = parseUploadKey(organizationId, object.key);
        // Not a form upload's key: not this sweep's to judge
        if (!parts) continue;
        if (inUse(parts.formId, parts.id) && !expiredIds.has(parts.id)) {
          // From before the records (or a record that was lost): a response or draft uses it, so it gets one
          const holder = use.holders.find((h) => h.file.id === parts.id && h.formId === parts.formId);
          if (!dryRun) {
            try {
              await prisma.formUpload.createMany({
                data: [{ id: parts.id, organizationId, formId: parts.formId, field: holder?.file.field ?? '', storageKey: object.key, name: parts.name, type: typeOfName(parts.name) ?? 'application/octet-stream', size: object.size, createdAt: object.lastModified ?? now }],
                skipDuplicates: true,
              });
            } catch {
              result.failed++;
              continue;
            }
          }
          result.objects_without_record_adopted.count++;
          result.objects_without_record_adopted.bytes += object.size;
          continue;
        }
        // Younger than the grace time, or of an age storage does not tell: an upload may be on its way to its record
        if (!object.lastModified || object.lastModified >= graceCutoff) continue;
        if (!spend()) continue;
        if (await remove(object.key, null)) {
          result.objects_without_record_deleted.count++;
          result.objects_without_record_deleted.bytes += object.size;
        }
      }
      if (!page.next) break;
      cursor = page.next;
    }
  } catch {
    // Storage could not be listed: nothing is concluded from a listing that is not whole
    listed = false;
    result.failed++;
  }

  if (listed) {
    // 4. Records whose object is not there (asked once more before anything is concluded)
    const gone = new Set<string>();
    for (let cursor: string | undefined; !result.stopped_early; ) {
      const records = await prisma.formUpload.findMany({
        where: { organizationId, createdAt: { lt: graceCutoff } },
        orderBy: { id: 'asc' },
        take: PAGE,
        ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      });
      for (const record of records) {
        if (seen.has(record.storageKey)) continue;
        // Removed above in this run (a dry run removed nothing, and would have)
        if (!inUse(record.formId, record.id) || expiredIds.has(record.id)) continue;
        if ((await exists(driver, record.storageKey)) !== false) continue;
        if (!spend()) break;
        if (!dryRun) {
          try {
            await prisma.formUpload.deleteMany({ where: { id: record.id, organizationId } });
          } catch {
            result.failed++;
            continue;
          }
        }
        gone.add(record.id);
        result.records_without_object_removed.count++;
        result.records_without_object_removed.bytes += record.size;
      }
      if (records.length < PAGE) break;
      cursor = records[records.length - 1]!.id;
    }

    // 5. Answers that point at a file that is not there: after a record was removed above, or with neither a
    //    record nor an object (a restored backup holds the answers, not the files)
    for (const holder of use.holders) {
      if (expiredIds.has(holder.file.id) || holder.updatedAt >= graceCutoff) continue;
      const key = uploadKey(organizationId, holder.formId, holder.file.id, holder.file.name);
      if (seen.has(key)) continue;
      if (!gone.has(holder.file.id) && (await exists(driver, key)) !== false) continue;
      if (!dryRun) {
        try {
          if (!(await markAnswer(holder.submissionId, holder.file, 'missing'))) continue;
        } catch {
          result.failed++;
          continue;
        }
      }
      result.answers_marked_missing++;
    }
  }
  return result;
}

/**
 * One sweep of one environment (2.2, 2.3). A dry run reads everything and changes nothing. With another sweep
 * of the same environment running, it answers `skipped: 'busy'` at once.
 */
export async function sweepFormUploads(organizationId: string, options: SweepOptions = {}): Promise<SweepResult> {
  const settled = {
    dryRun: options.dryRun === true,
    now: options.now ?? new Date(),
    limit: Math.min(MAX_SWEEP_LIMIT, Math.max(1, Math.floor(options.limit ?? DEFAULT_SWEEP_LIMIT))),
    graceHours: Math.max(1, options.graceHours ?? graceHours()),
  };
  const driver = getStorageDriver();
  if (!driver) return { ...emptyResult(settled.dryRun), skipped: 'no_storage' };
  // The turn is a transaction-scoped advisory lock: it is given up when this ends, however it ends. The sweep's
  // own reads and writes go through the pool, not through this transaction, so nothing is held but the turn.
  return prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const [turn] = await tx.$queryRaw<Array<{ locked: boolean }>>`select pg_try_advisory_xact_lock(hashtext(${`loomwork-form-uploads:${organizationId}`})) as locked`;
      if (!turn?.locked) return { ...emptyResult(settled.dryRun), skipped: 'busy' as const };
      return run(organizationId, driver, settled);
    },
    { timeout: LOCK_MS, maxWait: 10_000 }
  );
}

export interface SweepTotals {
  environments: number;
  removed: number;
  bytes: number;
  expired: number;
  adopted: number;
  marked_missing: number;
  failed: number;
  stopped_early: number;
}

/** The daily job: every environment in turn. One environment's trouble does not stop the others. */
export async function sweepAllFormUploads(options: SweepOptions & { organizationId?: string } = {}): Promise<SweepTotals> {
  const totals: SweepTotals = { environments: 0, removed: 0, bytes: 0, expired: 0, adopted: 0, marked_missing: 0, failed: 0, stopped_early: 0 };
  const orgs = await prisma.organization.findMany({ where: { ...(options.organizationId && { id: options.organizationId }) }, select: { id: true }, orderBy: { id: 'asc' } });
  for (const org of orgs) {
    let r: SweepResult;
    try {
      r = await sweepFormUploads(org.id, options);
    } catch (error) {
      totals.failed++;
      console.error(`Form upload sweep failed for environment ${org.id}: ${error instanceof Error ? error.name : 'error'}`);
      continue;
    }
    if (r.skipped) continue;
    const removed = r.unused_deleted.count + r.objects_without_record_deleted.count + r.records_without_object_removed.count;
    if (removed || r.expired.count || r.objects_without_record_adopted.count || r.answers_marked_missing || r.failed || r.stopped_early) {
      totals.environments++;
      // Counts and the environment's id: never a file's name or a person's
      console.log(
        `Form upload sweep ${org.id}: unused ${r.unused_deleted.count}, expired ${r.expired.count}, without record ${r.objects_without_record_deleted.count} deleted / ${r.objects_without_record_adopted.count} adopted, without object ${r.records_without_object_removed.count}, marked missing ${r.answers_marked_missing}, failed ${r.failed}${r.stopped_early ? ', stopped early' : ''}`
      );
    }
    totals.removed += removed;
    totals.bytes += r.unused_deleted.bytes + r.expired.bytes + r.objects_without_record_deleted.bytes;
    totals.expired += r.expired.count;
    totals.adopted += r.objects_without_record_adopted.count;
    totals.marked_missing += r.answers_marked_missing;
    totals.failed += r.failed;
    if (r.stopped_early) totals.stopped_early++;
  }
  return totals;
}
