import type { Email, EmailSender } from './email-sender';

const TIMEOUT_MS = 15_000;

/**
 * Sends through Resend's web API. Ordinary email (SMTP) would not work, because
 * Render blocks its ports on free servers.
 */
export class ResendSender implements EmailSender {
  /** `address` changes only in tests, which must not reach the real one. */
  constructor(
    private readonly settings: { apiKey: string; from: string; to: string },
    private readonly address = 'https://api.resend.com',
  ) {}

  async send({ key, subject, text }: Email): Promise<void> {
    const { apiKey, from, to } = this.settings;
    const response = await fetch(`${this.address}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        // Resend remembers it for 24 hours and sends the email once.
        'Idempotency-Key': key,
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const reason = (await response.text()).slice(0, 500);
      throw new Error(`Resend answered ${response.status}: ${reason}`);
    }
  }
}
