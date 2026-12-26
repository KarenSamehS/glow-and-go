import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { EmailAlert, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EmailSender } from './email-sender';

const MINUTE = 60 * 1000;

/**
 * How long to wait after each try that fails. Six tries in about nine hours,
 * well inside the 24 hours in which Resend notices a repeated email.
 */
const WAITS = [1, 5, 30, 120, 360].map((minutes) => minutes * MINUTE);
const MAX_ATTEMPTS = WAITS.length + 1;

/**
 * Emails Karen in the background about things that wait for Karen.
 *
 * The queue is the email_alerts table. An alert is saved in the same step as
 * its order, payment or delivery choice, so none is lost if the server stops,
 * and a customer never waits for an email.
 *
 * It does not ask the database again and again, which would keep the free one
 * awake and use up its hours. It looks when there is a new alert, when a retry
 * is due and when the server starts.
 */
@Injectable()
export class AlertsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AlertsService.name);
  private running: Promise<void> | null = null;
  private isWokenAgain = false;
  private isStopped = false;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EmailSender) private readonly sender: EmailSender | null,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.sender) {
      this.logger.warn('Email alerts are off. See api/.env.example.');
    }
    void this.wake();
  }

  async onModuleDestroy(): Promise<void> {
    this.isStopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  /**
   * An alert to save together with the order or payment it is about, or nothing
   * while alerts are off. Call `wake` once it is saved.
   *
   * Never put a customer's name, phone or address in it: email is less private
   * than the dashboard.
   */
  newAlert(
    subject: string,
    body: string,
  ): Prisma.EmailAlertCreateWithoutOrderInput | undefined {
    return this.sender ? { subject, body } : undefined;
  }

  /**
   * Sends every alert that is due. Callers that answer a customer must not wait
   * for it. It never fails.
   */
  wake(): Promise<void> {
    if (!this.sender || this.isStopped) return Promise.resolve();
    // If it is already busy, it looks once more before it ends.
    this.isWokenAgain = true;
    this.running ??= this.run(this.sender).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(sender: EmailSender): Promise<void> {
    try {
      while (this.isWokenAgain && !this.isStopped) {
        this.isWokenAgain = false;
        await this.sendDue(sender);
      }
      await this.planRetry();
    } catch (error) {
      this.logger.error('The email alerts could not be read.', error);
      this.wakeIn(MINUTE);
    }
  }

  private async sendDue(sender: EmailSender): Promise<void> {
    for (;;) {
      if (this.isStopped) return;
      const alert = await this.prisma.emailAlert.findFirst({
        where: { ...UNSENT, nextAttemptAt: { lte: new Date() } },
        orderBy: { id: 'asc' },
      });
      if (!alert) return;
      if (await this.claim(alert)) await this.send(sender, alert);
    }
  }

  /**
   * Counts the try and sets the next one before sending. If the server stops
   * halfway, the alert is then tried again. Only one server can count the same
   * try, so two never send one alert together.
   */
  private async claim({ id, attempts }: EmailAlert): Promise<boolean> {
    const { count } = await this.prisma.emailAlert.updateMany({
      where: { id, attempts },
      data: {
        attempts: attempts + 1,
        nextAttemptAt: new Date(Date.now() + (WAITS[attempts] ?? 0)),
      },
    });
    return count === 1;
  }

  /** Its order can be deleted meanwhile, so updateMany: it accepts no match. */
  private async send(sender: EmailSender, alert: EmailAlert): Promise<void> {
    const { id, subject, body, createdAt } = alert;
    try {
      // The time keeps ids from different databases apart.
      const key = `glow-and-go-alert-${id}-${createdAt.getTime()}`;
      await sender.send({ key, subject, text: body });
    } catch (error) {
      const lastError = error instanceof Error ? error.message : String(error);
      const isLast = alert.attempts + 1 >= MAX_ATTEMPTS;
      this.logger[isLast ? 'error' : 'warn'](
        `Alert ${id} was not sent${isLast ? ', and will not be tried again' : ''}: ${lastError}`,
      );
      await this.prisma.emailAlert.updateMany({
        where: { id },
        data: { lastError },
      });
      return;
    }
    await this.prisma.emailAlert.updateMany({
      where: { id },
      data: { sentAt: new Date(), lastError: null },
    });
  }

  private async planRetry(): Promise<void> {
    const next = await this.prisma.emailAlert.findFirst({
      where: UNSENT,
      orderBy: { nextAttemptAt: 'asc' },
    });
    if (next) this.wakeIn(next.nextAttemptAt.getTime() - Date.now());
  }

  private wakeIn(milliseconds: number): void {
    clearTimeout(this.timer);
    if (this.isStopped) return;
    this.timer = setTimeout(
      () => void this.wake(),
      Math.max(milliseconds, 1000),
    );
    // Waiting for a retry must not keep the server from stopping.
    this.timer.unref();
  }
}

const UNSENT = {
  sentAt: null,
  attempts: { lt: MAX_ATTEMPTS },
} satisfies Prisma.EmailAlertWhereInput;
