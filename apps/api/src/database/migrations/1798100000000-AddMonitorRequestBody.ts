import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Request body for POST monitors (null for GET and HEAD). */
export class AddMonitorRequestBody1798100000000 implements MigrationInterface {
  name = 'AddMonitorRequestBody1798100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "monitors" ADD "request_body" text`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "monitors" DROP COLUMN "request_body"`);
  }
}
