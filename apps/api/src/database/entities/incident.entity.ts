import { IncidentSeverity, IncidentStatus } from '@pulsewatch/shared';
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
import { Workspace } from './workspace.entity';

@Entity('incidents')
// A monitor can never have two open incidents.
@Index('UQ_incidents_monitor_id_open', ['monitorId'], {
  unique: true,
  where: `"status" = 'OPEN'`,
})
export class Incident {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_incidents' })
  id!: string;

  @Index('IDX_incidents_monitor_id')
  @Column({ name: 'monitor_id', type: 'uuid' })
  monitorId!: string;

  @ManyToOne(() => Monitor, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'monitor_id', foreignKeyConstraintName: 'FK_incidents_monitor_id' })
  monitor?: Relation<Monitor>;

  /** Denormalized from the monitor for fast workspace listing. */
  @Index('IDX_incidents_workspace_id')
  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId!: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id', foreignKeyConstraintName: 'FK_incidents_workspace_id' })
  workspace?: Relation<Workspace>;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Index('IDX_incidents_status')
  @Column({ type: 'enum', enum: IncidentStatus, enumName: 'incident_status' })
  status!: IncidentStatus;

  @Column({
    type: 'enum',
    enum: IncidentSeverity,
    enumName: 'incident_severity',
    default: IncidentSeverity.MINOR,
  })
  severity!: IncidentSeverity;

  /** First error message of the failure streak. */
  @Column({ type: 'text' })
  cause!: string;

  /** Timestamp of the first failed check in the streak. */
  @Column({ name: 'started_at', type: 'timestamptz' })
  startedAt!: Date;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  @Column({ name: 'duration_seconds', type: 'int', nullable: true })
  durationSeconds!: number | null;
}
