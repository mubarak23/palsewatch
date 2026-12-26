import {
  type AuthResponse,
  changePasswordSchema,
  loginSchema,
  registerSchema,
  updateMeSchema,
  updateProfileSchema,
  updateWorkspaceSchema,
} from '@pulsewatch/shared';
import { http, HttpResponse } from 'msw';
import { db } from '../db';
import { currentUser, toUserDto } from '../serializers';
import { api, errorResponse, networkDelay, readJson, validationError } from '../utils';

function sessionBody(): AuthResponse | null {
  const user = currentUser();
  if (!user) return null;
  const { id, name, slug, statusPageEnabled } = db.current.workspace;
  return { user: toUserDto(user), workspace: { id, name, slug, statusPageEnabled } };
}

const unauthorized = () => errorResponse(401, 'Unauthorized');

export const authHandlers = [
  http.post(api('/auth/register'), async ({ request }) => {
    await networkDelay();
    const parsed = registerSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);

    const { name, email, password } = parsed.data;
    const data = db.current;
    if (data.users.some((u) => u.email === email)) {
      return errorResponse(409, 'An account with this email already exists');
    }
    const id = crypto.randomUUID();
    data.users.push({ id, name, email, password });
    data.currentUserId = id;
    data.workspace.name = `${name}'s Workspace`;
    return HttpResponse.json(sessionBody(), { status: 201 });
  }),

  http.post(api('/auth/login'), async ({ request }) => {
    await networkDelay();
    const parsed = loginSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);

    const data = db.current;
    const user = data.users.find(
      (u) => u.email === parsed.data.email && u.password === parsed.data.password,
    );
    if (!user) return errorResponse(401, 'Invalid email or password');
    data.currentUserId = user.id;
    return HttpResponse.json(sessionBody());
  }),

  http.post(api('/auth/logout'), async () => {
    await networkDelay();
    db.current.currentUserId = null;
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(api('/auth/me'), async () => {
    await networkDelay();
    const body = sessionBody();
    return body ? HttpResponse.json(body) : unauthorized();
  }),

  http.patch(api('/auth/me'), async ({ request }) => {
    await networkDelay();
    const user = currentUser();
    if (!user) return unauthorized();
    const parsed = updateMeSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);

    const { name, currentPassword, newPassword } = parsed.data;
    if (newPassword) {
      if (currentPassword !== user.password) {
        return errorResponse(400, 'Validation failed', [
          { field: 'currentPassword', message: 'Current password is incorrect' },
        ]);
      }
      user.password = newPassword;
    }
    if (name) user.name = name;
    return HttpResponse.json(toUserDto(user));
  }),

  http.patch(api('/auth/me/profile'), async ({ request }) => {
    await networkDelay();
    const user = currentUser();
    if (!user) return unauthorized();
    const parsed = updateProfileSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);
    user.name = parsed.data.name;
    return HttpResponse.json(toUserDto(user));
  }),

  http.patch(api('/auth/me/password'), async ({ request }) => {
    await networkDelay();
    const user = currentUser();
    if (!user) return unauthorized();
    const parsed = changePasswordSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);
    const { currentPassword, newPassword } = parsed.data;
    const fail = (field: string, message: string) =>
      errorResponse(400, message, [{ field, message }]);
    if (currentPassword !== user.password) {
      return fail('currentPassword', 'Current password is incorrect');
    }
    if (newPassword === currentPassword) {
      return fail('newPassword', 'New password must be different from the current one');
    }
    user.password = newPassword;
    return HttpResponse.json(toUserDto(user));
  }),

  http.patch(api('/workspace'), async ({ request }) => {
    await networkDelay();
    if (!currentUser()) return unauthorized();
    const parsed = updateWorkspaceSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);

    const ws = db.current.workspace;
    if (parsed.data.name !== undefined) ws.name = parsed.data.name;
    if (parsed.data.statusPageEnabled !== undefined) {
      ws.statusPageEnabled = parsed.data.statusPageEnabled;
    }
    return HttpResponse.json(ws);
  }),
];
