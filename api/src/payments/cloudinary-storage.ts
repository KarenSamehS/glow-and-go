import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import type { ImageType } from './image-type';
import type { ScreenshotStorage } from './screenshot-storage';

const FOLDER = 'payment-screenshots';
const LINK_SECONDS = 10 * 60;
const TIMEOUT_MS = 30_000;

/**
 * Keeps screenshots in Cloudinary as "authenticated" files, so nobody can open
 * one, or a resized copy, without a link signed with our secret.
 */
export class CloudinaryStorage implements ScreenshotStorage {
  private readonly account: Record<string, string | boolean>;

  /** `apiAddress` is only for tests, which must not reach the real one. */
  constructor(cloudinaryUrl: string, apiAddress?: string) {
    const match = /^cloudinary:\/\/([^:/@]+):([^:/@]+)@([\w-]+)$/.exec(
      cloudinaryUrl,
    );
    if (!match) {
      throw new Error(
        'CLOUDINARY_URL must look like cloudinary://key:secret@cloud-name.',
      );
    }
    this.account = {
      api_key: match[1],
      api_secret: match[2],
      cloud_name: match[3],
      secure: true,
      ...(apiAddress && { upload_prefix: apiAddress }),
    };
  }

  async save(file: Buffer, type: ImageType): Promise<string> {
    const publicId = `${FOLDER}/${randomUUID()}`;
    await new Promise<void>((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            ...this.account,
            public_id: publicId,
            type: 'authenticated',
            resource_type: 'image',
            timeout: TIMEOUT_MS,
          },
          (error) => (error ? reject(toError(error)) : resolve()),
        )
        .end(file);
    });
    return `${publicId}.${type}`;
  }

  link(id: string): Promise<string> {
    const { publicId, format } = split(id);
    return Promise.resolve(
      cloudinary.utils.private_download_url(publicId, format, {
        ...this.account,
        type: 'authenticated',
        resource_type: 'image',
        expires_at: Math.floor(Date.now() / 1000) + LINK_SECONDS,
      }),
    );
  }

  async delete(id: string): Promise<void> {
    // A constant, because the package's types leave out the account and timeout.
    const options = {
      ...this.account,
      type: 'authenticated' as const,
      resource_type: 'image' as const,
      timeout: TIMEOUT_MS,
    };
    try {
      await cloudinary.uploader.destroy(split(id).publicId, options);
    } catch (error) {
      throw toError(error as { message?: string });
    }
  }
}

/** Cloudinary keeps the name and the file type apart. */
function split(id: string) {
  const extension = extname(id);
  return {
    publicId: id.slice(0, -extension.length),
    format: extension.slice(1),
  };
}

/**
 * Cloudinary's errors are plain objects without a stack, and a failed delete
 * puts the message one level deeper.
 */
function toError(error: {
  message?: string;
  error?: { message?: string };
}): Error {
  const message = error.message ?? error.error?.message ?? 'unknown error';
  return new Error(`Cloudinary: ${message}`);
}
