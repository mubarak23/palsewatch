import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Spec §9: time of the first failed check in the current streak (incident startedAt). */
export class AddMonitorFirstFailureAt1797672300000 implements MigrationInterface {
  name = 'AddMonitorFirstFailureAt1797672300000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "monitors" ADD "first_failure_at" timestamptz`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "monitors" DROP COLUMN "first_failure_at"`);
  }
}
