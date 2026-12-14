import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  Unique,
} from 'typeorm';
import { User } from './user.entity';

@Entity('workspaces')
@Unique('UQ_workspaces_slug', ['slug'])
export class Workspace {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_workspaces' })
  id!: string;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  /** Public status page slug: name-derived plus a 4-character suffix. */
  @Column({ type: 'varchar', length: 60 })
  slug!: string;

  @Index('IDX_workspaces_owner_id')
  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_id', foreignKeyConstraintName: 'FK_workspaces_owner_id' })
  owner?: Relation<User>;

  @Column({ name: 'status_page_enabled', type: 'boolean', default: true })
  statusPageEnabled!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
