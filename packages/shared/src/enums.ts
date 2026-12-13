export enum MonitorStatus {
  PENDING = 'PENDING',
  UP = 'UP',
  DOWN = 'DOWN',
  PAUSED = 'PAUSED',
}

export enum CheckResult {
  SUCCESS = 'SUCCESS',
  FAILURE = 'FAILURE',
}

export enum IncidentStatus {
  OPEN = 'OPEN',
  RESOLVED = 'RESOLVED',
}

/** MAJOR if down > 15 min (updated by the worker). */
export enum IncidentSeverity {
  MINOR = 'MINOR',
  MAJOR = 'MAJOR',
}

export enum AlertChannelType {
  EMAIL = 'EMAIL',
  WEBHOOK = 'WEBHOOK',
}

export enum AlertEvent {
  MONITOR_DOWN = 'MONITOR_DOWN',
  MONITOR_RECOVERED = 'MONITOR_RECOVERED',
  SSL_EXPIRING = 'SSL_EXPIRING',
}

export enum DeliveryStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
}

export enum IncidentEventType {
  CHECK_FAILED = 'CHECK_FAILED',
  FAILURE_CONFIRMED = 'FAILURE_CONFIRMED',
  INCIDENT_OPENED = 'INCIDENT_OPENED',
  ALERT_DISPATCHED = 'ALERT_DISPATCHED',
  ALERT_FAILED = 'ALERT_FAILED',
  SERVICE_RECOVERED = 'SERVICE_RECOVERED',
  INCIDENT_RESOLVED = 'INCIDENT_RESOLVED',
}

export enum CheckErrorType {
  TIMEOUT = 'TIMEOUT',
  DNS = 'DNS',
  TLS = 'TLS',
  CONNECTION = 'CONNECTION',
  UNEXPECTED_STATUS = 'UNEXPECTED_STATUS',
  BLOCKED_TARGET = 'BLOCKED_TARGET',
  TOO_MANY_REDIRECTS = 'TOO_MANY_REDIRECTS',
  UNKNOWN = 'UNKNOWN',
}
