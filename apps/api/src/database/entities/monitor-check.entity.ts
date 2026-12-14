import { CheckErrorType, CheckResult, type CheckDiagnostics } from '@pulsewatch/shared';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { Monitor } from './monitor.entity';

@Entity('monitor_checks')
// (monitor_id, checked_at DESC): TypeORM can't express DESC, so the migration owns this index.
@Index('IDX_monitor_checks_monitor_id_checked_at', {
  synchronize: false,
})
export class MonitorCheck {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_monitor_checks' })
  id!: string;

  @Column({ name: 'monitor_id', type: 'uuid' })
  monitorId!: string;

  @ManyToOne(() => Monitor, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'monitor_id', foreignKeyConstraintName: 'FK_monitor_checks_monitor_id' })
  monitor?: Relation<Monitor>;

  @Column({ type: 'enum', enum: CheckResult, enumName: 'check_result' })
  result!: CheckResult;

  @Column({ name: 'http_status', type: 'int', nullable: true })
  httpStatus!: number | null;

  @Column({ name: 'response_time_ms', type: 'int' })
  responseTimeMs!: number;

  @Column({
    name: 'error_type',
    type: 'enum',
    enum: CheckErrorType,
    enumName: 'check_error_type',
    nullable: true,
  })
  errorType!: CheckErrorType | null;

  /** Truncated to 500 characters by the writer. */
  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;

  /** Stored for failures only. */
  @Column({ type: 'jsonb', nullable: true })
  diagnostics!: CheckDiagnostics | null;

  @Column({ name: 'checked_at', type: 'timestamptz' })
  checkedAt!: Date;
}
