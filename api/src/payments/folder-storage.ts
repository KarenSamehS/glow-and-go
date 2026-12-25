import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { ImageType } from './image-type';
import type { ScreenshotStorage } from './screenshot-storage';

/** Keeps screenshots in a folder, for trying the app on your own computer. */
export class FolderStorage implements ScreenshotStorage {
  constructor(private readonly folder: string) {}

  async save(file: Buffer, type: ImageType): Promise<string> {
    const id = `${randomUUID()}.${type}`;
    await mkdir(this.folder, { recursive: true });
    await writeFile(join(this.folder, id), file);
    return id;
  }

  /** The image itself, written as a link. Nobody else can open it. */
  async link(id: string): Promise<string> {
    const file = await readFile(join(this.folder, id));
    const type = extname(id) === '.jpg' ? 'jpeg' : extname(id).slice(1);
    return `data:image/${type};base64,${file.toString('base64')}`;
  }

  async delete(id: string): Promise<void> {
    await rm(join(this.folder, id), { force: true });
  }
}
