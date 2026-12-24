import { AddMonitorFirstFailureAt1797672300000 } from './1797672300000-AddMonitorFirstFailureAt';
import { AddAlertDeliveryIsTest1798000000000 } from './1798000000000-AddAlertDeliveryIsTest';
import { AddMonitorRequestBody1798100000000 } from './1798100000000-AddMonitorRequestBody';
import { AddSslAlerts1798200000000 } from './1798200000000-AddSslAlerts';
import { InitialSchema1797277273537 } from './1797277273537-InitialSchema';

/** Every migration, in order. Registered explicitly so ts-jest and compiled JS share one list. */
export const MIGRATIONS = [
  InitialSchema1797277273537,
  AddMonitorFirstFailureAt1797672300000,
  AddAlertDeliveryIsTest1798000000000,
  AddMonitorRequestBody1798100000000,
  AddSslAlerts1798200000000,
];
