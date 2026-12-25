import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { AuthResponse, UserDto } from '@pulsewatch/shared';
import * as argon2 from 'argon2';
import { DataSource, Repository } from 'typeorm';
import type { AuthUser, JwtPayload } from '../common/auth-user';
import { isUniqueViolation } from '../common/utils/pg-errors';
import { User, Workspace } from '../database/entities';
import { generateSlug } from '../workspaces/slug';
import { toWorkspaceDto } from '../workspaces/workspaces.service';
import type {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  UpdateMeDto,
  UpdateProfileDto,
} from './dto/auth.dto';

export const DUPLICATE_EMAIL_MESSAGE = 'An account with this email already exists';
export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
const SLUG_ATTEMPTS = 5;

const toUserDto = (u: User): UserDto => ({ id: u.id, name: u.name, email: u.email });

export interface AuthResult {
  body: AuthResponse;
  token: string;
}

@Injectable()
export class AuthService {
  /** Verified against when the email is unknown, so login timing doesn't reveal accounts. */
  private dummyHash: Promise<string> | undefined;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Workspace) private readonly workspaces: Repository<Workspace>,
    private readonly jwt: JwtService,
  ) {}

  /** Creates the user and their workspace in one transaction (spec §5.2 MVP rule). */
  async register(dto: RegisterDto): Promise<AuthResult> {
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    for (let attempt = 1; ; attempt++) {
      try {
        const { user, workspace } = await this.dataSource.transaction(async (tx) => {
          const user = await tx
            .getRepository(User)
            .save(
              tx.getRepository(User).create({ name: dto.name, email: dto.email, passwordHash }),
            );
          const workspaceName = `${dto.name}'s Workspace`.slice(0, 100);
          const workspace = await tx.getRepository(Workspace).save(
            tx.getRepository(Workspace).create({
              name: workspaceName,
              slug: generateSlug(dto.name),
              ownerId: user.id,
            }),
          );
          return { user, workspace };
        });
        return this.result(user, workspace);
      } catch (err) {
        if (isUniqueViolation(err, 'UQ_users_email')) {
          // No field details: the web app shows this one in an alert above the button (spec §10.4).
          throw new ConflictException(DUPLICATE_EMAIL_MESSAGE);
        }
        // Random slug suffix collided: try another one.
        if (isUniqueViolation(err, 'UQ_workspaces_slug') && attempt < SLUG_ATTEMPTS) continue;
        throw err;
      }
    }
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const user = await this.findWithPassword({ email: dto.email });
    const valid = await argon2.verify(
      user?.passwordHash ?? (await this.getDummyHash()),
      dto.password,
    );
    if (!user || !valid) throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);

    const workspace = await this.workspaces.findOneByOrFail({ ownerId: user.id });
    return this.result(user, workspace);
  }

  async me(auth: AuthUser): Promise<AuthResponse> {
    const user = await this.users.findOneBy({ id: auth.userId });
    const workspace =
      user && (await this.workspaces.findOneBy({ id: auth.workspaceId, ownerId: user.id }));
    // A valid token for a deleted account is treated as logged out.
    if (!user || !workspace) throw new UnauthorizedException('Not authenticated');
    return { user: toUserDto(user), workspace: toWorkspaceDto(workspace) };
  }

  async updateMe(auth: AuthUser, dto: UpdateMeDto): Promise<UserDto> {
    const user = await this.findWithPassword({ id: auth.userId });
    if (!user) throw new UnauthorizedException('Not authenticated');

    if (dto.newPassword !== undefined) {
      const fail = (message: string) =>
        new BadRequestException({
          message,
          details: [{ field: 'currentPassword', message }],
        });
      if (!dto.currentPassword) {
        throw fail('Current password is required to set a new password');
      }
      if (!(await argon2.verify(user.passwordHash, dto.currentPassword))) {
        throw fail('Current password is incorrect');
      }
      user.passwordHash = await argon2.hash(dto.newPassword, { type: argon2.argon2id });
    }
    if (dto.name !== undefined) user.name = dto.name;

    return toUserDto(await this.users.save(user));
  }

  /**
   * TODO(profile): implement, then turn the `it.todo`s in auth.int-spec.ts into tests.
   *
   * Pseudocode:
   *   user = await this.users.findOneBy({ id: auth.userId })
   *   if user is null:
   *       throw UnauthorizedException('Not authenticated')   // account deleted mid-session
   *   user.name = dto.name                                   // already trimmed + validated by the DTO
   *   saved = await this.users.save(user)
   *   return toUserDto(saved)                                // never return passwordHash
   *
   * Notes:
   *   - No password needed: the session cookie already proves who this is.
   *   - Email changes are out of scope (would need re-verification).
   */
  async updateProfile(auth: AuthUser, dto: UpdateProfileDto): Promise<UserDto> {
    void auth;
    void dto;
    throw new NotImplementedException('Updating the profile is not implemented yet');
  }

  /**
   * Changes the signed-in user's password after checking the current one.
   * The session cookie stays valid (the JWT carries no password version), so the user stays
   * signed in here and on other devices. Rate limited by @AuthThrottle() on the route.
   */
  async changePassword(auth: AuthUser, dto: ChangePasswordDto): Promise<UserDto> {
    const user = await this.findWithPassword({ id: auth.userId });
    if (!user) throw new UnauthorizedException('Not authenticated');

    const fieldError = (field: 'currentPassword' | 'newPassword', message: string) =>
      new BadRequestException({ message, details: [{ field, message }] });

    if (!(await argon2.verify(user.passwordHash, dto.currentPassword))) {
      throw fieldError('currentPassword', 'Current password is incorrect');
    }
    if (dto.newPassword === dto.currentPassword) {
      throw fieldError('newPassword', 'New password must be different from the current one');
    }

    user.passwordHash = await argon2.hash(dto.newPassword, { type: argon2.argon2id });
    return toUserDto(await this.users.save(user));
  }

  private findWithPassword(where: { email: string } | { id: string }): Promise<User | null> {
    return this.users.createQueryBuilder('u').addSelect('u.passwordHash').where(where).getOne();
  }

  private async result(user: User, workspace: Workspace): Promise<AuthResult> {
    const payload: JwtPayload = { sub: user.id, workspaceId: workspace.id };
    return {
      token: await this.jwt.signAsync(payload),
      body: { user: toUserDto(user), workspace: toWorkspaceDto(workspace) },
    };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= argon2.hash('pulsewatch-timing-dummy', { type: argon2.argon2id });
    return this.dummyHash;
  }
}
