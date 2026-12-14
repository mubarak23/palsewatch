import { AlertChannel } from './alert-channel.entity';
import { AlertDelivery } from './alert-delivery.entity';
import { Incident } from './incident.entity';
import { IncidentEvent } from './incident-event.entity';
import { Monitor } from './monitor.entity';
import { MonitorCheck } from './monitor-check.entity';
import { User } from './user.entity';
import { Workspace } from './workspace.entity';

export {
  AlertChannel,
  AlertDelivery,
  Incident,
  IncidentEvent,
  Monitor,
  MonitorCheck,
  User,
  Workspace,
};

/** Every entity, registered explicitly (works for compiled JS and ts-jest alike). */
export const ENTITIES = [
  User,
  Workspace,
  Monitor,
  MonitorCheck,
  Incident,
  IncidentEvent,
  AlertChannel,
  AlertDelivery,
];
