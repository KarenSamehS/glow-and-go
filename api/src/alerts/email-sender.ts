import { ResendSender } from './resend-sender';

export interface Email {
  /** The same for every try, so a repeat is not sent twice. */
  key: string;
  subject: string;
  text: string;
}

/** Sends emails to Karen. Fails if the email service did not accept one. */
export abstract class EmailSender {
  abstract send(email: Email): Promise<void>;
}

const DEFAULT_FROM = 'Glow & Go <onboarding@resend.dev>';

/** Null means alerts are off. Setting only half of it up is a mistake. */
export function chooseSender(env: NodeJS.ProcessEnv): EmailSender | null {
  const { RESEND_API_KEY: apiKey, ALERT_EMAIL_TO: to } = env;
  if (!apiKey && !to) return null;
  if (!apiKey || !to) {
    throw new Error(
      `Email alerts also need ${apiKey ? 'ALERT_EMAIL_TO' : 'RESEND_API_KEY'}. See api/.env.example.`,
    );
  }
  return new ResendSender({
    apiKey,
    to,
    from: env.ALERT_EMAIL_FROM || DEFAULT_FROM,
  });
}
