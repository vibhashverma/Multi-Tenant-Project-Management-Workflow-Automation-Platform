import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/env';
import { hmacSha256, safeEqual } from '../../lib/crypto';

export interface StorageProvider {
  readonly name: string;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Short-lived URL that lets the holder download one object. Issued only after authorization. */
  signedDownloadUrl(key: string, fileName: string, contentType: string): Promise<{ url: string; expiresAt: Date }>;
  ready(): Promise<boolean>;
}

const contentDisposition = (fileName: string) =>
  `attachment; filename="${fileName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;

/**
 * LOCAL DISK ADAPTER (development/single-node). Objects live under
 * STORAGE_LOCAL_DIR; downloads go through /api/v1/files/<key> with an
 * HMAC-SHA256 signature and expiry — the same contract as S3 presigned URLs.
 */
export class LocalStorageProvider implements StorageProvider {
  readonly name = 'local';
  constructor(private readonly root: string) {}

  private resolve(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error('Invalid storage key');
    return full;
  }

  async put(key: string, body: Buffer) {
    const file = this.resolve(key);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, body, { flag: 'wx' });
  }

  async delete(key: string) {
    await fsp.rm(this.resolve(key), { force: true });
  }

  async signedDownloadUrl(key: string, fileName: string, contentType: string) {
    const expiresAt = new Date(Date.now() + env.SIGNED_URL_TTL_SECONDS * 1000);
    const exp = Math.floor(expiresAt.getTime() / 1000);
    const sig = signLocal(key, exp, fileName, contentType);
    const qs = new URLSearchParams({ exp: String(exp), name: fileName, type: contentType, sig });
    return { url: `${env.API_PUBLIC_URL}/api/v1/files/${key.split('/').map(encodeURIComponent).join('/')}?${qs}`, expiresAt };
  }

  openRead(key: string): Readable {
    return fs.createReadStream(this.resolve(key));
  }

  async ready() {
    await fsp.mkdir(this.root, { recursive: true });
    return true;
  }
}

export function signLocal(key: string, exp: number, fileName: string, contentType: string) {
  return hmacSha256(env.STORAGE_SIGNING_SECRET, `${key}\n${exp}\n${fileName}\n${contentType}`);
}

export function verifyLocalSignature(key: string, exp: number, fileName: string, contentType: string, sig: string) {
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  return safeEqual(signLocal(key, exp, fileName, contentType), sig);
}

/**
 * S3-COMPATIBLE ADAPTER — AWS S3, MinIO (Docker Compose), Cloudflare R2,
 * DigitalOcean Spaces. Uses SDK v3 presigned GET URLs. Request timeouts are
 * enforced through the SDK's requestHandler options.
 */
export class S3StorageProvider implements StorageProvider {
  readonly name = 's3';
  private readonly client = new S3Client({
    region: env.STORAGE_REGION,
    endpoint: env.STORAGE_ENDPOINT,
    forcePathStyle: env.STORAGE_FORCE_PATH_STYLE,
    credentials: env.STORAGE_ACCESS_KEY ? { accessKeyId: env.STORAGE_ACCESS_KEY, secretAccessKey: env.STORAGE_SECRET_KEY ?? '' } : undefined,
    maxAttempts: 3,
    requestHandler: { requestTimeout: 15000, connectionTimeout: 5000 },
  });

  async put(key: string, body: Buffer, contentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: key, Body: body, ContentType: contentType }));
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: key }));
  }

  async signedDownloadUrl(key: string, fileName: string, contentType: string) {
    const expiresAt = new Date(Date.now() + env.SIGNED_URL_TTL_SECONDS * 1000);
    const url = await getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: key, ResponseContentDisposition: contentDisposition(fileName), ResponseContentType: contentType }),
      { expiresIn: env.SIGNED_URL_TTL_SECONDS },
    );
    return { url, expiresAt };
  }

  async ready() {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: env.STORAGE_BUCKET }));
      return true;
    } catch {
      return false;
    }
  }
}

let provider: StorageProvider | undefined;
export function getStorage(): StorageProvider {
  provider ??= env.STORAGE_PROVIDER === 's3' ? new S3StorageProvider() : new LocalStorageProvider(path.resolve(env.STORAGE_LOCAL_DIR));
  return provider;
}
export function setStorage(p: StorageProvider | undefined) {
  provider = p;
}
export { contentDisposition };
