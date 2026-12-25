import { Module } from '@nestjs/common';
import { AlertsService } from './alerts.service';
import { chooseSender, EmailSender } from './email-sender';

@Module({
  providers: [
    AlertsService,
    { provide: EmailSender, useFactory: () => chooseSender(process.env) },
  ],
  exports: [AlertsService],
})
export class AlertsModule {}
