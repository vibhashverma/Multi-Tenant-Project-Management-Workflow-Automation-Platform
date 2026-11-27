import type { OrgRole, PlatformRole } from '@worksphere/shared';
import type { Logger } from 'pino';

declare global {
  namespace Express {
    interface AuthContext {
      userId: string;
      sessionId: string;
      platformRole: PlatformRole;
      email: string;
      name: string;
    }

    interface TenantContext {
      organizationId: string;
      membershipId: string;
      role: OrgRole;
    }

    interface Request {
      /** Correlation id (X-Request-Id), echoed in responses, logs, audit entries and job payloads. */
      requestId: string;
      log: Logger;
      auth?: AuthContext;
      tenant?: TenantContext;
    }
  }
}

export {};
