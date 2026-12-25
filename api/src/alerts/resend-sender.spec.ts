import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chooseSender } from './email-sender';
import { ResendSender } from './resend-sender';

const EMAIL = { key: 'alert-1', subject: 'New order', text: 'Hello' };

/** Checked against a stand-in on this computer, never the real Resend. */
describe('ResendSender', () => {
  let server: Server;
  let sender: ResendSender;
  let requests: { url?: string; headers: object; body: unknown }[];
  let status: number;

  beforeEach(async () => {
    requests = [];
    status = 200;
    server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => (body += String(chunk)));
      request.on('end', () => {
        const { url, headers } = request;
        requests.push({ url, headers, body: JSON.parse(body) });
        response.writeHead(status);
        response.end('{"name":"validation_error","message":"Bad key"}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    sender = new ResendSender(
      { apiKey: 're_test', from: 'a@example.com', to: 'b@example.com' },
      `http://127.0.0.1:${port}`,
    );
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('sends one email, with a key that stops a repeat', async () => {
    await sender.send(EMAIL);
    expect(requests).toEqual([
      {
        url: '/emails',
        headers: expect.objectContaining({
          authorization: 'Bearer re_test',
          'idempotency-key': 'alert-1',
          'content-type': 'application/json',
        }) as object,
        body: {
          from: 'a@example.com',
          to: ['b@example.com'],
          subject: 'New order',
          text: 'Hello',
        },
      },
    ]);
  });

  it('fails with the reason when Resend refuses', async () => {
    status = 401;
    await expect(sender.send(EMAIL)).rejects.toThrow(/401.*Bad key/);
  });
});

describe('chooseSender', () => {
  it('is off without settings, and never half on', () => {
    expect(chooseSender({})).toBeNull();
    const RESEND_API_KEY = 're_test';
    const ALERT_EMAIL_TO = 'b@example.com';
    expect(chooseSender({ RESEND_API_KEY, ALERT_EMAIL_TO })).toBeInstanceOf(
      ResendSender,
    );
    expect(() => chooseSender({ RESEND_API_KEY })).toThrow('ALERT_EMAIL_TO');
    expect(() => chooseSender({ ALERT_EMAIL_TO })).toThrow('RESEND_API_KEY');
  });
});
