/** The authenticated principal, attached to the request by JwtAuthGuard. */
export interface AuthUser {
  userId: string;
  workspaceId: string;
}

/** JWT payload stored in the session cookie. */
export interface JwtPayload {
  sub: string;
  workspaceId: string;
}
