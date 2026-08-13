type R2ObjectLike = {
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
};

type R2BucketLike = {
  put(key: string, value: ArrayBuffer | Uint8Array | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<R2ObjectLike | null>;
  delete(key: string): Promise<void>;
  head(key: string): Promise<unknown | null>;
};

export type FileStorageHealth =
  | { ok: true }
  | { ok: false; code: "R2_UNAVAILABLE" };

export interface FileStorageAdapter {
  storeFile(key: string, bytes: ArrayBuffer, contentType: string): Promise<void>;
  loadFile(key: string): Promise<{ bytes: ArrayBuffer; contentType: string } | null>;
  deleteFile(key: string): Promise<void>;
  checkHealth(): Promise<FileStorageHealth>;
}

export class R2FileStorageAdapter implements FileStorageAdapter {
  private readonly injectedBucket?: R2BucketLike;

  constructor(bucket?: R2BucketLike) {
    this.injectedBucket = bucket;
  }

  private async bucket() {
    return this.injectedBucket ?? bucketBinding();
  }

  async storeFile(key: string, bytes: ArrayBuffer, contentType: string) {
    const bucket = await this.bucket();
    await bucket.put(key, bytes, { httpMetadata: { contentType } });
  }

  async loadFile(key: string) {
    const bucket = await this.bucket();
    const object = await bucket.get(key);
    if (!object) return null;
    return {
      bytes: await object.arrayBuffer(),
      contentType: object.httpMetadata?.contentType ?? "application/octet-stream",
    };
  }

  async deleteFile(key: string) {
    const bucket = await this.bucket();
    await bucket.delete(key);
  }

  async checkHealth(): Promise<FileStorageHealth> {
    try {
      const bucket = await this.bucket();
      await bucket.head("health/read-only-probe");
      return { ok: true };
    } catch {
      return { ok: false, code: "R2_UNAVAILABLE" };
    }
  }
}

async function bucketBinding(): Promise<R2BucketLike> {
  const runtime = await import("cloudflare:workers");
  const binding = (runtime.env as unknown as { BUCKET?: R2BucketLike }).BUCKET;
  if (!binding) throw new Error("Cloudflare R2 binding BUCKET is unavailable");
  return binding;
}
