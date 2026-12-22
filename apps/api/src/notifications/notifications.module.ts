import { Module } from '@nestjs/common';
import { SafeHttpModule } from '../monitoring/safe-http/safe-http.module';
import { NotificationProcessor } from './notification.processor';
import { EmailSender, WebhookSender } from './senders';

/** Worker side of alerts: the `notifications` processor and its senders. */
@Module({
  imports: [SafeHttpModule],
  providers: [EmailSender, WebhookSender, NotificationProcessor],
})
export class NotificationsModule {}
