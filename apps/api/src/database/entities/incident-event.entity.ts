import { IncidentEventType } from '@pulsewatch/shared';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { Incident } from './incident.entity';

@Entity('incident_events')
@Index('IDX_incident_events_incident_id_created_at', ['incidentId', 'createdAt'])
export class IncidentEvent {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_incident_events' })
  id!: string;

  @Column({ name: 'incident_id', type: 'uuid' })
  incidentId!: string;

  @ManyToOne(() => Incident, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'incident_id',
    foreignKeyConstraintName: 'FK_incident_events_incident_id',
  })
  incident?: Relation<Incident>;

  @Column({
    name: 'event_type',
    type: 'enum',
    enum: IncidentEventType,
    enumName: 'incident_event_type',
  })
  eventType!: IncidentEventType;

  @Column({ type: 'text' })
  message!: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
