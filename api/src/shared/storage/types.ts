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
  contentSecurityPolicy?: string;
  contentTypeOptions?: string;
}

/** A place to keep uploaded files. Keys are paths like `org-1/uploads/photo.jpg`. */
export interface StorageDriver {
  readonly name: 'azure' | 's3';
  /** Create the container/bucket if the backend allows it (no-op otherwise). */
  ensureReady(): Promise<void>;
  put(key: string, body: Buffer, contentType: string, options?: StoragePutOptions): Promise<void>;
  get(key: string): Promise<Buffer>;
  head(key: string): Promise<StorageObjectInfo>;
  delete(key: string): Promise<void>;
  publicUrl(key: string): string;
}
