import { Context } from './security';

export interface SessionRequest {
  headers: Record<string, string | undefined>;
  user: { id: string; name: string; email: string; is_operator: boolean };
  sessionToken: string;
}

/** Populated only after SessionGuard and TenantGuard have both passed. */
export interface TenantRequest extends SessionRequest {
  context: Context;
}
