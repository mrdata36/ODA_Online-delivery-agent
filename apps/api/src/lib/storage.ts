import { createHash, randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Logger } from 'pino';
import type { Env } from '../config/env.js';
import { HttpError } from './http.js';

export const MAX_IMAGE_BYTES = Math.round(2.5 * 1024 * 1024);
export const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads');

export type ImageFolder = 'avatars' | 'menu';
export type ImageExtension = '.jpg' | '.png' | '.webp';

/** Magic-byte validation. Returns null when the buffer is not a PNG, JPEG or WebP image. */
export function detectImageExtension(buf: Buffer): ImageExtension | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return '.png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF'
    && buf.subarray(8, 12).toString('ascii') === 'WEBP') return '.webp';
  return null;
}

/** Validates size + magic bytes; throws HttpError otherwise. */
export function assertValidImage(buf: unknown): { buffer: Buffer; ext: ImageExtension } {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    throw new HttpError(400, 'INVALID_IMAGE', 'Pakia faili halali la picha (PNG, JPG au WebP).');
  }
  if (buf.length > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'IMAGE_TOO_LARGE', 'Ukubwa wa picha usizidi 2.5 MB.');
  }
  const ext = detectImageExtension(buf);
  if (!ext) throw new HttpError(400, 'INVALID_IMAGE_TYPE', 'Aina ya picha hairuhusiwi. Tumia PNG, JPG au WebP.');
  return { buffer: buf, ext };
}

export interface StorageProvider {
  readonly name: 'local' | 'cloudinary';
  /** Stores the image and returns ONLY its URL (relative path for local, https URL for cloudinary). */
  upload(input: { buffer: Buffer; ext: ImageExtension; folder: ImageFolder; prefix: string }): Promise<string>;
  /** Best-effort delete of an image previously returned by `upload`. Never throws. */
  remove(url: string | null | undefined): Promise<void>;
}

const safeSegment = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'file';

export function createLocalStorage(root = UPLOAD_ROOT): StorageProvider {
  const publicPrefix = (folder: string) => `/uploads/${folder}/`;
  return {
    name: 'local',
    async upload({ buffer, ext, folder, prefix }) {
      const dir = path.join(root, folder);
      await mkdir(dir, { recursive: true });
      const fileName = `${safeSegment(prefix)}-${randomBytes(8).toString('hex')}${ext}`;
      await writeFile(path.join(dir, fileName), buffer);
      return `${publicPrefix(folder)}${fileName}`;
    },
    async remove(url) {
      if (!url || url.includes('..')) return;
      for (const folder of ['avatars', 'menu']) {
        if (url.startsWith(publicPrefix(folder))) {
          await unlink(path.join(root, folder, path.basename(url))).catch(() => undefined);
        }
      }
    },
  };
}

type CloudinaryConfig = { cloudName: string; apiKey: string; apiSecret: string };

const sign = (params: Record<string, string>, secret: string) => {
  const toSign = Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join('&');
  return createHash('sha1').update(toSign + secret).digest('hex');
};

export function createCloudinaryStorage(
  cfg: CloudinaryConfig,
  fetchImpl: typeof fetch = fetch,
  logger?: Logger,
): StorageProvider {
  const cloudName = cfg.cloudName.trim().replace(/^['"]+|['"]+$/g, '');
  const apiKey = cfg.apiKey.trim().replace(/^['"]+|['"]+$/g, '');
  const apiSecret = cfg.apiSecret.trim().replace(/^['"]+|['"]+$/g, '');
  const base = `https://api.cloudinary.com/v1_1/${cloudName}/image`;
  const urlPattern = new RegExp(`^https://res\\.cloudinary\\.com/${cloudName}/image/upload/(?:v\\d+/)?(.+)\\.[a-z0-9]+$`, 'i');
  return {
    name: 'cloudinary',
    async upload({ buffer, ext, folder, prefix }) {
      const timestamp = String(Math.floor(Date.now() / 1000));
      const publicId = `${safeSegment(prefix)}-${randomBytes(8).toString('hex')}`;
      const params = { folder: `oda/${folder}`, public_id: publicId, timestamp };
      const form = new FormData();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      form.set('file', new Blob([new Uint8Array(buffer)], { type: mime }), `${publicId}${ext}`);
      for (const [key, value] of Object.entries(params)) form.set(key, value);
      form.set('api_key', apiKey);
      form.set('signature', sign(params, apiSecret));
      let response: Response;
      try {
        response = await fetchImpl(`${base}/upload`, { method: 'POST', body: form });
      } catch (err) {
        logger?.error(
          {
            cloudName,
            folder,
            error: err instanceof Error ? err.message : String(err),
          },
          'Cloudinary image upload failed',
        );
        throw new HttpError(502, 'STORAGE_UPLOAD_FAILED', 'Imeshindikana kuhifadhi picha. Jaribu tena.');
      }
      const body = await response.json().catch(() => null) as { secure_url?: string; error?: { message?: string } } | null;
      if (!response.ok || !body?.secure_url) {
        const cloudinaryError = body?.error?.message;
        logger?.error(
          {
            status: response.status,
            cloudName,
            folder,
            apiKeyLen: apiKey.length,
            apiSecretLen: apiSecret.length,
            cloudinaryError,
          },
          'Cloudinary image upload failed',
        );
        const msgLower = (cloudinaryError ?? '').toLowerCase();
        let message = 'Imeshindikana kuhifadhi picha. Jaribu tena.';
        if (response.status === 401 || response.status === 403 || msgLower.includes('signature') || msgLower.includes('api_key')) {
          message = 'Imeshindikana kuhifadhi picha: uthibitisho wa Cloudinary umekataliwa (kagua API key/secret kwenye seva).';
        } else if (response.status === 404 || msgLower.includes('cloud_name')) {
          message = 'Imeshindikana kuhifadhi picha: jina la Cloudinary halipatikani kwenye seva.';
        } else if (response.status === 400 && msgLower.includes('file size')) {
          message = 'Ukubwa wa picha usizidi 2.5 MB.';
        }
        throw new HttpError(502, 'STORAGE_UPLOAD_FAILED', message);
      }
      return body.secure_url;
    },
    async remove(url) {
      const publicId = url ? urlPattern.exec(url)?.[1] : undefined;
      if (!publicId) return;
      const timestamp = String(Math.floor(Date.now() / 1000));
      const params = { public_id: publicId, timestamp };
      const form = new FormData();
      for (const [key, value] of Object.entries(params)) form.set(key, value);
      form.set('api_key', apiKey);
      form.set('signature', sign(params, apiSecret));
      await fetchImpl(`${base}/destroy`, { method: 'POST', body: form }).catch(() => undefined);
    },
  };
}

export function createStorage(env: Env, logger?: Logger): StorageProvider {
  if (env.STORAGE_PROVIDER === 'cloudinary') {
    return createCloudinaryStorage(
      {
        cloudName: env.CLOUDINARY_CLOUD_NAME!,
        apiKey: env.CLOUDINARY_API_KEY!,
        apiSecret: env.CLOUDINARY_API_SECRET!,
      },
      fetch,
      logger,
    );
  }
  return createLocalStorage();
}
