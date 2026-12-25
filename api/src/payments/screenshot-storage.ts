import { CloudinaryStorage } from './cloudinary-storage';
import { FolderStorage } from './folder-storage';
import type { ImageType } from './image-type';

/** Where payment screenshots are kept. Only their ids are in the database. */
export abstract class ScreenshotStorage {
  /** Saves a screenshot and returns its id. */
  abstract save(file: Buffer, type: ImageType): Promise<string>;
  /** Something a browser can show as an image, for a short time. */
  abstract link(id: string): Promise<string>;
  abstract delete(id: string): Promise<void>;
}

/**
 * Cloudinary on the live site, a folder on your computer. It never falls back
 * to a folder by itself, because the live server's disk is wiped at every
 * update and the screenshots would be lost.
 */
export function chooseStorage(env: NodeJS.ProcessEnv): ScreenshotStorage {
  if (env.CLOUDINARY_URL) return new CloudinaryStorage(env.CLOUDINARY_URL);
  if (env.SCREENSHOT_FOLDER) return new FolderStorage(env.SCREENSHOT_FOLDER);
  throw new Error(
    'Set CLOUDINARY_URL, or SCREENSHOT_FOLDER on your own computer. See api/.env.example.',
  );
}
