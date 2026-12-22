import { AlertEvent, DeliveryStatus } from '@pulsewatch/shared';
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
import { AlertChannel } from './alert-channel.entity';
import { Incident } from './incident.entity';

@Entity('alert_deliveries')
// (channel_id, created_at DESC): TypeORM can't express DESC, so the migration owns this index.
@Index('IDX_alert_deliveries_channel_id_created_at', {
  synchronize: false,
})
export class AlertDelivery {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_alert_deliveries' })
  id!: string;

  @Column({ name: 'channel_id', type: 'uuid' })
  channelId!: string;

  @ManyToOne(() => AlertChannel, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'channel_id',
    foreignKeyConstraintName: 'FK_alert_deliveries_channel_id',
  })
  channel?: Relation<AlertChannel>;

  /** Null for channel test sends. */
  @Index('IDX_alert_deliveries_incident_id')
  @Column({ name: 'incident_id', type: 'uuid', nullable: true })
  incidentId!: string | null;

  @ManyToOne(() => Incident, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'incident_id',
    foreignKeyConstraintName: 'FK_alert_deliveries_incident_id',
  })
  incident?: Relation<Incident> | null;

  @Column({ type: 'enum', enum: AlertEvent, enumName: 'alert_event' })
  event!: AlertEvent;

  /** A test send from the alerts page (no incident). */
  @Column({ name: 'is_test', type: 'boolean', default: false })
  isTest!: boolean;

  @Column({ type: 'enum', enum: DeliveryStatus, enumName: 'delivery_status' })
  status!: DeliveryStatus;

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @Column({ name: 'response_code', type: 'int', nullable: true })
  responseCode!: number | null;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt!: Date | null;
}
