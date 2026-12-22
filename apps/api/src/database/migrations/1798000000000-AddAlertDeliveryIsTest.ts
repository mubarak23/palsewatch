import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Marks test sends from the alerts page, which have no incident (Phase 5). */
export class AddAlertDeliveryIsTest1798000000000 implements MigrationInterface {
  name = 'AddAlertDeliveryIsTest1798000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "alert_deliveries" ADD "is_test" boolean NOT NULL DEFAULT false`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "alert_deliveries" DROP COLUMN "is_test"`);
  }
}
