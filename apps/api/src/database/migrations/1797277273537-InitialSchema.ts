import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Initial schema (spec §5). Hand-written so index and constraint names are stable and the
 * DESC / partial indexes TypeORM can't express are included.
 */
export class InitialSchema1797277273537 implements MigrationInterface {
  name = 'InitialSchema1797277273537';

  public async up(q: QueryRunner): Promise<void> {
    // ---------- enums ----------
    await q.query(`CREATE TYPE "monitor_status" AS ENUM ('PENDING', 'UP', 'DOWN', 'PAUSED')`);
    await q.query(`CREATE TYPE "check_result" AS ENUM ('SUCCESS', 'FAILURE')`);
    await q.query(`CREATE TYPE "incident_status" AS ENUM ('OPEN', 'RESOLVED')`);
    await q.query(`CREATE TYPE "incident_severity" AS ENUM ('MINOR', 'MAJOR')`);
    await q.query(`CREATE TYPE "alert_channel_type" AS ENUM ('EMAIL', 'WEBHOOK')`);
    await q.query(
      `CREATE TYPE "alert_event" AS ENUM ('MONITOR_DOWN', 'MONITOR_RECOVERED', 'SSL_EXPIRING')`,
    );
    await q.query(`CREATE TYPE "delivery_status" AS ENUM ('PENDING', 'SENT', 'FAILED')`);
    await q.query(
      `CREATE TYPE "incident_event_type" AS ENUM ('CHECK_FAILED', 'FAILURE_CONFIRMED', 'INCIDENT_OPENED', 'ALERT_DISPATCHED', 'ALERT_FAILED', 'SERVICE_RECOVERED', 'INCIDENT_RESOLVED')`,
    );
    await q.query(
      `CREATE TYPE "check_error_type" AS ENUM ('TIMEOUT', 'DNS', 'TLS', 'CONNECTION', 'UNEXPECTED_STATUS', 'BLOCKED_TARGET', 'TOO_MANY_REDIRECTS', 'UNKNOWN')`,
    );

    // ---------- users ----------
    await q.query(`
      CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(100) NOT NULL,
        "email" varchar(255) NOT NULL,
        "password_hash" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_users" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_users_email" UNIQUE ("email")
      )`);

    // ---------- workspaces ----------
    await q.query(`
      CREATE TABLE "workspaces" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(100) NOT NULL,
        "slug" varchar(60) NOT NULL,
        "owner_id" uuid NOT NULL,
        "status_page_enabled" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_workspaces" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_workspaces_slug" UNIQUE ("slug"),
        CONSTRAINT "FK_workspaces_owner_id" FOREIGN KEY ("owner_id")
          REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`);
    await q.query(`CREATE INDEX "IDX_workspaces_owner_id" ON "workspaces" ("owner_id")`);

    // ---------- monitors ----------
    await q.query(`
      CREATE TABLE "monitors" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "workspace_id" uuid NOT NULL,
        "name" varchar(100) NOT NULL,
        "url" text NOT NULL,
        "method" varchar(10) NOT NULL DEFAULT 'GET',
        "interval_seconds" integer NOT NULL DEFAULT 60,
        "timeout_ms" integer NOT NULL DEFAULT 10000,
        "expected_status" integer NOT NULL DEFAULT 200,
        "expected_body_contains" text,
        "headers" jsonb NOT NULL DEFAULT '{}',
        "alerts_enabled" boolean NOT NULL DEFAULT true,
        "show_on_status_page" boolean NOT NULL DEFAULT true,
        "status" "monitor_status" NOT NULL DEFAULT 'PENDING',
        "consecutive_failures" integer NOT NULL DEFAULT 0,
        "consecutive_successes" integer NOT NULL DEFAULT 0,
        "last_checked_at" timestamptz,
        "last_response_time_ms" integer,
        "last_http_status" integer,
        "ssl_expires_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_monitors" PRIMARY KEY ("id"),
        CONSTRAINT "FK_monitors_workspace_id" FOREIGN KEY ("workspace_id")
          REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`);
    await q.query(`CREATE INDEX "IDX_monitors_workspace_id" ON "monitors" ("workspace_id")`);

    // ---------- monitor_checks ----------
    await q.query(`
      CREATE TABLE "monitor_checks" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "monitor_id" uuid NOT NULL,
        "result" "check_result" NOT NULL,
        "http_status" integer,
        "response_time_ms" integer NOT NULL,
        "error_type" "check_error_type",
        "error_message" text,
        "diagnostics" jsonb,
        "checked_at" timestamptz NOT NULL,
        CONSTRAINT "PK_monitor_checks" PRIMARY KEY ("id"),
        CONSTRAINT "FK_monitor_checks_monitor_id" FOREIGN KEY ("monitor_id")
          REFERENCES "monitors"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`);
    await q.query(
      `CREATE INDEX "IDX_monitor_checks_monitor_id_checked_at" ON "monitor_checks" ("monitor_id", "checked_at" DESC)`,
    );

    // ---------- incidents ----------
    await q.query(`
      CREATE TABLE "incidents" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "monitor_id" uuid NOT NULL,
        "workspace_id" uuid NOT NULL,
        "title" varchar(200) NOT NULL,
        "status" "incident_status" NOT NULL,
        "severity" "incident_severity" NOT NULL DEFAULT 'MINOR',
        "cause" text NOT NULL,
        "started_at" timestamptz NOT NULL,
        "resolved_at" timestamptz,
        "duration_seconds" integer,
        CONSTRAINT "PK_incidents" PRIMARY KEY ("id"),
        CONSTRAINT "FK_incidents_monitor_id" FOREIGN KEY ("monitor_id")
          REFERENCES "monitors"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_incidents_workspace_id" FOREIGN KEY ("workspace_id")
          REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`);
    await q.query(`CREATE INDEX "IDX_incidents_monitor_id" ON "incidents" ("monitor_id")`);
    await q.query(`CREATE INDEX "IDX_incidents_workspace_id" ON "incidents" ("workspace_id")`);
    await q.query(`CREATE INDEX "IDX_incidents_status" ON "incidents" ("status")`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_incidents_monitor_id_open" ON "incidents" ("monitor_id") WHERE "status" = 'OPEN'`,
    );

    // ---------- incident_events ----------
    await q.query(`
      CREATE TABLE "incident_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "incident_id" uuid NOT NULL,
        "event_type" "incident_event_type" NOT NULL,
        "message" text NOT NULL,
        "metadata" jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_incident_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_incident_events_incident_id" FOREIGN KEY ("incident_id")
          REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`);
    await q.query(
      `CREATE INDEX "IDX_incident_events_incident_id_created_at" ON "incident_events" ("incident_id", "created_at")`,
    );

    // ---------- alert_channels ----------
    await q.query(`
      CREATE TABLE "alert_channels" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "workspace_id" uuid NOT NULL,
        "type" "alert_channel_type" NOT NULL,
        "name" varchar(100) NOT NULL,
        "destination" text NOT NULL,
        "events" "alert_event" array NOT NULL DEFAULT '{MONITOR_DOWN,MONITOR_RECOVERED,SSL_EXPIRING}',
        "enabled" boolean NOT NULL DEFAULT true,
        "last_delivery_status" "delivery_status",
        "last_delivery_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_alert_channels" PRIMARY KEY ("id"),
        CONSTRAINT "FK_alert_channels_workspace_id" FOREIGN KEY ("workspace_id")
          REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`);
    await q.query(
      `CREATE INDEX "IDX_alert_channels_workspace_id" ON "alert_channels" ("workspace_id")`,
    );

    // ---------- alert_deliveries ----------
    await q.query(`
      CREATE TABLE "alert_deliveries" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "channel_id" uuid NOT NULL,
        "incident_id" uuid,
        "event" "alert_event" NOT NULL,
        "status" "delivery_status" NOT NULL,
        "attempts" integer NOT NULL DEFAULT 0,
        "response_code" integer,
        "error" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "delivered_at" timestamptz,
        CONSTRAINT "PK_alert_deliveries" PRIMARY KEY ("id"),
        CONSTRAINT "FK_alert_deliveries_channel_id" FOREIGN KEY ("channel_id")
          REFERENCES "alert_channels"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_alert_deliveries_incident_id" FOREIGN KEY ("incident_id")
          REFERENCES "incidents"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )`);
    await q.query(
      `CREATE INDEX "IDX_alert_deliveries_channel_id_created_at" ON "alert_deliveries" ("channel_id", "created_at" DESC)`,
    );
    await q.query(
      `CREATE INDEX "IDX_alert_deliveries_incident_id" ON "alert_deliveries" ("incident_id")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'alert_deliveries',
      'alert_channels',
      'incident_events',
      'incidents',
      'monitor_checks',
      'monitors',
      'workspaces',
      'users',
    ]) {
      await q.query(`DROP TABLE "${table}"`);
    }
    for (const type of [
      'check_error_type',
      'incident_event_type',
      'delivery_status',
      'alert_event',
      'alert_channel_type',
      'incident_severity',
      'incident_status',
      'check_result',
      'monitor_status',
    ]) {
      await q.query(`DROP TYPE "${type}"`);
    }
  }
}
