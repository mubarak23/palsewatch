import { AlertChannelType, AlertEvent, DeliveryStatus } from '@pulsewatch/shared';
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

export const ALL_ALERT_EVENTS = Object.values(AlertEvent);

@Entity('alert_channels')
export class AlertChannel {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_alert_channels' })
  id!: string;

  @Index('IDX_alert_channels_workspace_id')
  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId!: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'workspace_id',
    foreignKeyConstraintName: 'FK_alert_channels_workspace_id',
  })
  workspace?: Relation<Workspace>;

  @Column({ type: 'enum', enum: AlertChannelType, enumName: 'alert_channel_type' })
  type!: AlertChannelType;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  /** An email address or an HTTPS URL, depending on `type`. */
  @Column({ type: 'text' })
  destination!: string;

  @Column({
    type: 'enum',
    enum: AlertEvent,
    enumName: 'alert_event',
    array: true,
    default: ALL_ALERT_EVENTS,
  })
  events!: AlertEvent[];

  @Column({ type: 'boolean', default: true })
  enabled!: boolean;

  @Column({
    name: 'last_delivery_status',
    type: 'enum',
    enum: DeliveryStatus,
    enumName: 'delivery_status',
    nullable: true,
  })
  lastDeliveryStatus!: DeliveryStatus | null;

  @Column({ name: 'last_delivery_at', type: 'timestamptz', nullable: true })
  lastDeliveryAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
