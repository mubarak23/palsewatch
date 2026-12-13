import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Marks a route as not requiring auth. Read by the global JwtAuthGuard (Phase 2). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
