import { mkdtemp, readdir } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CloudinaryStorage } from './cloudinary-storage';
import { FolderStorage } from './folder-storage';
import { chooseStorage } from './screenshot-storage';

// Cloudinary's package only speaks https, and the stand-in below is plain http.
jest.mock('https', () => jest.requireActual<object>('http'));

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

describe('chooseStorage', () => {
  it('uses Cloudinary when it is set up, and a folder only if asked to', () => {
    const CLOUDINARY_URL = 'cloudinary://key:secret@cloud';
    expect(
      chooseStorage({ CLOUDINARY_URL, SCREENSHOT_FOLDER: 'x' }),
    ).toBeInstanceOf(CloudinaryStorage);
    expect(chooseStorage({ SCREENSHOT_FOLDER: 'x' })).toBeInstanceOf(
      FolderStorage,
    );
  });

  it('stops the API when there is nowhere to keep screenshots', () => {
    expect(() => chooseStorage({})).toThrow('CLOUDINARY_URL');
    expect(() => chooseStorage({ CLOUDINARY_URL: 'https://x' })).toThrow(
      'CLOUDINARY_URL',
    );
  });
});

describe('FolderStorage', () => {
  it('saves, shows and deletes a screenshot', async () => {
    const folder = join(await mkdtemp(join(tmpdir(), 'glow-')), 'new');
    const storage = new FolderStorage(folder);
    const id = await storage.save(PNG, 'png');
    expect(id).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(await storage.link(id)).toBe(
      `data:image/png;base64,${PNG.toString('base64')}`,
    );
    await storage.delete(id);
    expect(await readdir(folder)).toEqual([]);
  });
});

/**
 * Checks what is sent to Cloudinary against a stand-in on this computer. It
 * cannot show that the real Cloudinary accepts it.
 */
describe('CloudinaryStorage', () => {
  let server: Server;
  let storage: CloudinaryStorage;
  let requests: { path?: string; body: string }[];
  let status: number;

  beforeEach(async () => {
    requests = [];
    status = 200;
    server = createServer((request: IncomingMessage, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        requests.push({
          path: request.url,
          body: Buffer.concat(chunks).toString('latin1'),
        });
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(
          status === 200 ? '{"result":"ok"}' : '{"error":{"message":"No"}}',
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    storage = new CloudinaryStorage(
      'cloudinary://key:secret@cloud',
      `http://127.0.0.1:${port}`,
    );
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('uploads as authenticated, so a plain link cannot open it', async () => {
    const id = await storage.save(PNG, 'png');
    expect(id).toMatch(/^payment-screenshots\/[0-9a-f-]{36}\.png$/);
    expect(requests).toHaveLength(1);
    const [{ path, body }] = requests;
    expect(path).toBe('/v1_1/cloud/image/upload');
    expect(body).toMatch(/name="type"\s+authenticated\s/);
    expect(body).toContain(id.replace('.png', ''));
    expect(body).toMatch(/name="signature"/);
    expect(body).toContain(PNG.toString('latin1'));
    expect(body).not.toContain('secret');
  });

  it('fails when Cloudinary refuses', async () => {
    status = 401;
    await expect(storage.save(PNG, 'png')).rejects.toThrow('No');
  });

  it('makes a signed link that runs out in ten minutes', async () => {
    const link = new URL(await storage.link('payment-screenshots/a.png'));
    const values = Object.fromEntries(link.searchParams);
    expect(link.pathname).toBe('/v1_1/cloud/image/download');
    expect(values).toMatchObject({
      public_id: 'payment-screenshots/a',
      format: 'png',
      type: 'authenticated',
      signature: expect.any(String) as string,
    });
    const minutes = (Number(values.expires_at) - Date.now() / 1000) / 60;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10.1);
  });

  it('deletes the authenticated copy', async () => {
    await storage.delete('payment-screenshots/a.png');
    expect(requests[0].path).toBe('/v1_1/cloud/image/destroy');
    expect(decodeURIComponent(requests[0].body)).toMatch(/authenticated/);
    status = 401;
    await expect(storage.delete('a.png')).rejects.toThrow('No');
  });
});
