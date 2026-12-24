import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * SSL expiry alerts (spec §7.4): the last threshold alerted per monitor, and deliveries that
 * point at a monitor (SSL alerts have no incident) with their details in `metadata`.
 */
export class AddSslAlerts1798200000000 implements MigrationInterface {
  name = 'AddSslAlerts1798200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "monitors" ADD "ssl_alerted_threshold" integer`);
    await q.query(`ALTER TABLE "alert_deliveries" ADD "monitor_id" uuid`);
    await q.query(`ALTER TABLE "alert_deliveries" ADD "metadata" jsonb`);
    await q.query(
      `CREATE INDEX "IDX_alert_deliveries_monitor_id" ON "alert_deliveries" ("monitor_id")`,
    );
    await q.query(
      `ALTER TABLE "alert_deliveries" ADD CONSTRAINT "FK_alert_deliveries_monitor_id"
       FOREIGN KEY ("monitor_id") REFERENCES "monitors"("id") ON DELETE CASCADE`,
    );
    // Incident alerts written before this migration: fill in their monitor.
    await q.query(
      `UPDATE "alert_deliveries" d SET "monitor_id" = i."monitor_id"
       FROM "incidents" i WHERE d."incident_id" = i."id" AND d."monitor_id" IS NULL`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "alert_deliveries" DROP CONSTRAINT "FK_alert_deliveries_monitor_id"`,
    );
    await q.query(`DROP INDEX "IDX_alert_deliveries_monitor_id"`);
    await q.query(`ALTER TABLE "alert_deliveries" DROP COLUMN "metadata"`);
    await q.query(`ALTER TABLE "alert_deliveries" DROP COLUMN "monitor_id"`);
    await q.query(`ALTER TABLE "monitors" DROP COLUMN "ssl_alerted_threshold"`);
  }
}
