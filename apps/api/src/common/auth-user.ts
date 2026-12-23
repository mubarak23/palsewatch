/** The authenticated principal, attached to the request by JwtAuthGuard. */
export interface AuthUser {
  userId: string;
  workspaceId: string;
  /** When the session cookie's JWT expires (epoch ms); long-lived SSE streams close then. */
  expiresAt?: number;
}

/** JWT payload stored in the session cookie. */
export interface JwtPayload {
  sub: string;
  workspaceId: string;
  /** Set by jsonwebtoken (epoch seconds). */
  exp?: number;
}
