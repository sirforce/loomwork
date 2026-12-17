export interface StorageObjectInfo {
  size: number;
  contentType: string;
}

/** A place to keep uploaded files. Keys are paths like `org-1/uploads/photo.jpg`. */
export interface StorageDriver {
  readonly name: 'azure' | 's3';
  /** Create the container/bucket if the backend allows it (no-op otherwise). */
  ensureReady(): Promise<void>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  head(key: string): Promise<StorageObjectInfo>;
  delete(key: string): Promise<void>;
  publicUrl(key: string): string;
}
