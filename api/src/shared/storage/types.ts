export interface StorageObjectInfo {
  size: number;
  contentType: string;
}

/**
 * Optional headers when storing an object. Active types (SVG) set Content-Disposition,
 * Content-Security-Policy and X-Content-Type-Options so browsers do not run them as documents
 * on the media origin.
 */
export interface StoragePutOptions {
  contentDisposition?: string;
  /** Kept with the object and sent back as `Cache-Control` by both drivers' storage (spec 082). */
  cacheControl?: string;
  contentSecurityPolicy?: string;
  contentTypeOptions?: string;
}

/** One object of a listing (spec 082). */
export interface StorageListedObject {
  key: string;
  size: number;
  /** When it was last written; null when the storage does not say. */
  lastModified: Date | null;
}

export interface StorageListPage {
  objects: StorageListedObject[];
  /** Pass it to `list` for the next page; null on the last one. */
  next: string | null;
}

export interface StorageObjectStream extends StorageObjectInfo {
  body: import('node:stream').Readable;
}

/** A place to keep uploaded files. Keys are paths like `org-1/uploads/photo.jpg`. */
export interface StorageDriver {
  readonly name: 'azure' | 's3';
  /** Create the container/bucket if the backend allows it (no-op otherwise). */
  ensureReady(): Promise<void>;
  put(key: string, body: Buffer, contentType: string, options?: StoragePutOptions): Promise<void>;
  get(key: string): Promise<Buffer>;
  head(key: string): Promise<StorageObjectInfo>;
  /** The object as a stream, so a large file is passed on without being held in memory (spec 082). */
  getStream(key: string): Promise<StorageObjectStream>;
  /**
   * One page of the objects whose key starts with `prefix`, in the storage's own order (spec 082). The prefix
   * may not be empty: nothing lists a whole bucket.
   */
  list(prefix: string, cursor?: string, limit?: number): Promise<StorageListPage>;
  delete(key: string): Promise<void>;
  publicUrl(key: string): string;
}
