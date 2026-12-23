/**
 * A response's file, read through the API (spec 082, 2.5): people are no longer given the storage address. The
 * file is found from the answer itself, in this environment and this form only, and streamed with headers that
 * make it a download and nothing else.
 */
import type { Readable } from 'node:stream';
import { prisma } from '../../shared/database/client.js';
import { getStorageDriver } from '../../shared/storage/index.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { storageUnavailable, typeOfName, uploadKey } from './uploads.js';
import { fileAnswers } from './upload-sweep.js';

const FIELD = /^[a-z][a-z0-9_]{0,39}$/;
/** One answer for everything that is not a file of this response: nothing is told about what exists elsewhere. */
const notFound = () => new ApiError({ status: 404, code: 'NOT_FOUND', message: 'File not found' });

/** The headers every download carries, whatever the file is. */
export const DOWNLOAD_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; sandbox",
  'cache-control': 'private, no-store',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-site',
};

export interface OpenedFile {
  body: Readable;
  size: number;
  type: string;
  /** Safe in a header: letters, digits, dot, dash and underscore */
  filename: string;
}

function isMissing(error: unknown): boolean {
  const e = error as { name?: string; code?: string; statusCode?: number; $metadata?: { httpStatusCode?: number } } | null;
  return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.code === 'BlobNotFound' || e?.statusCode === 404 || e?.$metadata?.httpStatusCode === 404;
}

export async function openSubmissionFile(organizationId: string, formId: string, submissionId: string, field: string): Promise<OpenedFile> {
  if (!FIELD.test(field)) throw notFound();
  const submission = await prisma.formSubmission.findFirst({ where: { id: submissionId, organizationId, formId }, select: { answers: true } });
  if (!submission) throw notFound();
  const file = fileAnswers(submission.answers).find((f) => f.field === field);
  if (!file) throw notFound();
  const raw = (submission.answers as Record<string, { expired?: unknown }>)[field];
  if (!file.live) {
    throw raw?.expired === true
      ? new ApiError({ status: 404, code: 'FILE_EXPIRED', message: 'This file was removed when it expired. The response still says what it was called.' })
      : new ApiError({ status: 404, code: 'FILE_MISSING', message: 'This file is no longer in storage.' });
  }
  // The type the API gave the file when it was uploaded; anything else is not one of its files
  const type = typeOfName(file.name);
  if (!type) throw notFound();
  const driver = getStorageDriver();
  if (!driver) throw storageUnavailable();
  try {
    const opened = await driver.getStream(uploadKey(organizationId, formId, file.id, file.name));
    return { body: opened.body, size: opened.size, type, filename: file.name.replace(/[^\w.-]+/g, '_').slice(-120) || 'file' };
  } catch (error) {
    if (isMissing(error)) throw new ApiError({ status: 404, code: 'FILE_MISSING', message: 'This file is no longer in storage.' });
    throw storageUnavailable();
  }
}
