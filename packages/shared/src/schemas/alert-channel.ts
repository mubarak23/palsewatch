import { z } from 'zod';
import { AlertChannelType, AlertEvent } from '../enums';

export const MAX_ALERT_CHANNELS_PER_WORKSPACE = 20;

const base = {
  name: z.string().trim().min(1, 'Name is required').max(100),
  events: z
    .array(z.nativeEnum(AlertEvent))
    .min(1, 'Select at least one event')
    .default(Object.values(AlertEvent)),
  enabled: z.boolean().default(true),
};

export const createAlertChannelSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal(AlertChannelType.EMAIL),
    destination: z.string().trim().toLowerCase().email('Enter a valid email address').max(255),
    ...base,
  }),
  z.object({
    type: z.literal(AlertChannelType.WEBHOOK),
    destination: z
      .string()
      .trim()
      .max(2048)
      .url('Enter a valid URL')
      .refine((v) => v.toLowerCase().startsWith('https://'), 'Webhook URL must use https://'),
    ...base,
  }),
]);
export type CreateAlertChannelInput = z.input<typeof createAlertChannelSchema>;

export const updateAlertChannelSchema = z.object({
  name: base.name.optional(),
  destination: z.string().trim().max(2048).optional(),
  events: z.array(z.nativeEnum(AlertEvent)).min(1).optional(),
  enabled: z.boolean().optional(),
});
export type UpdateAlertChannelInput = z.input<typeof updateAlertChannelSchema>;
