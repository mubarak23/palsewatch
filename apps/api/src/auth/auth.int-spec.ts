import { Workspace } from '../database/entities';
import { createTestApp, registerUser, sessionCookie, type TestApp } from '../test/app';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
beforeEach(() => t.reset());
afterAll(() => t?.close());

const register = (body: Record<string, unknown>) => t.http().post('/api/auth/register').send(body);
const login = (email: string, password: string) =>
  t.http().post('/api/auth/login').send({ email, password });

describe('POST /api/auth/register', () => {
  it('creates the user and workspace and sets an httpOnly session cookie', async () => {
    const res = await register({
      name: 'Ada Lovelace',
      email: '  Ada@Example.COM ',
      password: 'Password123',
    }).expect(201);

    expect(res.body).toEqual({
      user: { id: expect.any(String), name: 'Ada Lovelace', email: 'ada@example.com' },
      workspace: {
        id: expect.any(String),
        name: "Ada Lovelace's Workspace",
        slug: expect.stringMatching(/^ada-lovelace-[a-z0-9]{4}$/),
        statusPageEnabled: true,
      },
    });
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/^pw_session=[^;]+/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);

    const workspace = await t.dataSource.getRepository(Workspace).findOneByOrFail({
      id: res.body.workspace.id,
    });
    expect(workspace.ownerId).toBe(res.body.user.id);
  });

  it('stores an argon2id hash, never the password', async () => {
    await register({ name: 'Ada', email: 'ada@example.com', password: 'Password123' });
    const [row] = await t.dataSource.query(`SELECT password_hash FROM users`);
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
  });

  it('returns 409 for a duplicate email (case-insensitive)', async () => {
    await register({ name: 'Ada', email: 'ada@example.com', password: 'Password123' }).expect(201);
    const res = await register({
      name: 'Other',
      email: 'ADA@example.com',
      password: 'Password123',
    }).expect(409);
    expect(res.body).toMatchObject({
      statusCode: 409,
      error: 'Conflict',
      message: 'An account with this email already exists',
    });
    expect(res.body).not.toHaveProperty('details'); // shown as a form alert, not on a field
    // The failed transaction left no orphan workspace behind.
    expect(await t.dataSource.getRepository(Workspace).count()).toBe(1);
  });

  it('validates the body', async () => {
    const res = await register({ name: '', email: 'nope', password: 'short' }).expect(400);
    expect(res.body.message).toBe('Validation failed');
    const fields = (res.body.details as { field: string }[]).map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['name', 'email', 'password']));
  });

  it('requires a letter and a number in the password', async () => {
    const res = await register({
      name: 'Ada',
      email: 'ada@example.com',
      password: 'onlyletters',
    }).expect(400);
    expect(res.body.details).toContainEqual({
      field: 'password',
      message: 'Password must contain at least one number',
    });
  });

  it('rejects unknown fields', async () => {
    await register({
      name: 'Ada',
      email: 'ada@example.com',
      password: 'Password123',
      isAdmin: true,
    }).expect(400);
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await register({ name: 'Ada', email: 'ada@example.com', password: 'Password123' }).expect(201);
  });

  it('logs in with the right password and sets the cookie', async () => {
    const res = await login('ADA@example.com', 'Password123').expect(200);
    expect(res.body.user.email).toBe('ada@example.com');
    expect(sessionCookie(res.headers['set-cookie'])).toMatch(/^pw_session=/);
  });

  it('returns 401 for a bad password', async () => {
    const res = await login('ada@example.com', 'WrongPassword1').expect(401);
    expect(res.body).toMatchObject({ statusCode: 401, message: 'Invalid email or password' });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('returns the same 401 for an unknown email', async () => {
    const res = await login('nobody@example.com', 'Password123').expect(401);
    expect(res.body.message).toBe('Invalid email or password');
  });
});

describe('session', () => {
  it('GET /me works with the cookie and returns 401 without it', async () => {
    const session = await registerUser(t, 'Grace Hopper');
    const me = await t.http().get('/api/auth/me').set('Cookie', session.cookie).expect(200);
    expect(me.body).toEqual({
      user: { id: session.user.id, name: 'Grace Hopper', email: session.user.email },
      workspace: expect.objectContaining({
        id: session.workspace.id,
        slug: session.workspace.slug,
      }),
    });

    const anon = await t.http().get('/api/auth/me').expect(401);
    expect(anon.body).toEqual({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'Not authenticated',
    });
  });

  it('rejects a tampered token', async () => {
    const session = await registerUser(t);
    const tampered = `${session.cookie.slice(0, -2)}xx`;
    await t.http().get('/api/auth/me').set('Cookie', tampered).expect(401);
  });

  it('treats a token for a deleted account as logged out', async () => {
    const session = await registerUser(t);
    await t.dataSource.query(`DELETE FROM users WHERE id = $1`, [session.user.id]);
    await t.http().get('/api/auth/me').set('Cookie', session.cookie).expect(401);
  });

  it('logout clears the cookie', async () => {
    const session = await registerUser(t);
    const res = await t.http().post('/api/auth/logout').set('Cookie', session.cookie).expect(204);
    const cleared = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cleared).toMatch(/^pw_session=;/);
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});

describe('PATCH /api/auth/me', () => {
  it('updates the name', async () => {
    const session = await registerUser(t);
    const res = await t
      .http()
      .patch('/api/auth/me')
      .set('Cookie', session.cookie)
      .send({ name: 'Ada King' })
      .expect(200);
    expect(res.body).toEqual({ ...session.user, name: 'Ada King' });
  });

  it('changes the password only with the correct current password', async () => {
    const session = await registerUser(t);
    const patch = (body: object) =>
      t.http().patch('/api/auth/me').set('Cookie', session.cookie).send(body);

    const missing = await patch({ newPassword: 'NewPassword456' }).expect(400);
    expect(missing.body.details).toEqual([
      { field: 'currentPassword', message: 'Current password is required to set a new password' },
    ]);
    const wrong = await patch({ currentPassword: 'nope', newPassword: 'NewPassword456' }).expect(
      400,
    );
    expect(wrong.body.details[0].message).toBe('Current password is incorrect');

    await patch({ currentPassword: 'Password123', newPassword: 'NewPassword456' }).expect(200);
    await login(session.user.email, 'Password123').expect(401);
    await login(session.user.email, 'NewPassword456').expect(200);
  });
});

describe('PATCH /api/workspace', () => {
  it('updates the name and status page flag of the current workspace', async () => {
    const session = await registerUser(t);
    const res = await t
      .http()
      .patch('/api/workspace')
      .set('Cookie', session.cookie)
      .send({ name: 'Acme', statusPageEnabled: false })
      .expect(200);
    expect(res.body).toEqual({
      id: session.workspace.id,
      name: 'Acme',
      slug: session.workspace.slug,
      statusPageEnabled: false,
    });
  });

  it('requires auth', async () => {
    await t.http().patch('/api/workspace').send({ name: 'x' }).expect(401);
  });
});

describe('rate limiting', () => {
  let limited: TestApp;
  beforeAll(async () => {
    limited = await createTestApp({ throttle: { enabled: true } });
  });
  afterAll(() => limited?.close());

  it('allows 10 auth requests per minute, then returns 429', async () => {
    for (let i = 0; i < 10; i++) {
      await limited
        .http()
        .post('/api/auth/login')
        .send({ email: 'x@example.com', password: 'x' })
        .expect(401);
    }
    const res = await limited
      .http()
      .post('/api/auth/login')
      .send({ email: 'x@example.com', password: 'x' })
      .expect(429);
    expect(res.body.statusCode).toBe(429);
  });

  it('does not count GET /auth/me against the auth limit', async () => {
    for (let i = 0; i < 12; i++) await limited.http().get('/api/auth/me').expect(401);
  });
});
