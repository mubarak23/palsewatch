import { MonitorStatus, type MonitorMethod } from '@pulsewatch/shared';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { Workspace } from './workspace.entity';

@Entity('monitors')
export class Monitor {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_monitors' })
  id!: string;

  @Index('IDX_monitors_workspace_id')
  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId!: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id', foreignKeyConstraintName: 'FK_monitors_workspace_id' })
  workspace?: Relation<Workspace>;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  @Column({ type: 'text' })
  url!: string;

  @Column({ type: 'varchar', length: 10, default: 'GET' })
  method!: MonitorMethod;

  @Column({ name: 'interval_seconds', type: 'int', default: 60 })
  intervalSeconds!: number;

  @Column({ name: 'timeout_ms', type: 'int', default: 10000 })
  timeoutMs!: number;

  @Column({ name: 'expected_status', type: 'int', default: 200 })
  expectedStatus!: number;

  @Column({ name: 'expected_body_contains', type: 'text', nullable: true })
  expectedBodyContains!: string | null;

  /** Sent with POST checks; null for GET and HEAD. */
  @Column({ name: 'request_body', type: 'text', nullable: true })
  requestBody!: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  headers!: Record<string, string>;

  @Column({ name: 'alerts_enabled', type: 'boolean', default: true })
  alertsEnabled!: boolean;

  @Column({ name: 'show_on_status_page', type: 'boolean', default: true })
  showOnStatusPage!: boolean;

  @Column({
    type: 'enum',
    enum: MonitorStatus,
    enumName: 'monitor_status',
    default: MonitorStatus.PENDING,
  })
  status!: MonitorStatus;

  @Column({ name: 'consecutive_failures', type: 'int', default: 0 })
  consecutiveFailures!: number;

  @Column({ name: 'consecutive_successes', type: 'int', default: 0 })
  consecutiveSuccesses!: number;

  /** First failed check of the current failure streak; null while succeeding (spec §9). */
  @Column({ name: 'first_failure_at', type: 'timestamptz', nullable: true })
  firstFailureAt!: Date | null;

  @Column({ name: 'last_checked_at', type: 'timestamptz', nullable: true })
  lastCheckedAt!: Date | null;

  @Column({ name: 'last_response_time_ms', type: 'int', nullable: true })
  lastResponseTimeMs!: number | null;

  @Column({ name: 'last_http_status', type: 'int', nullable: true })
  lastHttpStatus!: number | null;

  /** Certificate expiry from the ssl-scan job (https monitors only). */
  @Column({ name: 'ssl_expires_at', type: 'timestamptz', nullable: true })
  sslExpiresAt!: Date | null;

  /** Last SSL_EXPIRING threshold alerted (14, 7 or 1 days); null after a renewal. */
  @Column({ name: 'ssl_alerted_threshold', type: 'int', nullable: true })
  sslAlertedThreshold!: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
