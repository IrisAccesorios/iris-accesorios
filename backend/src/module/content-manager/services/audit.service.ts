import { Injectable, Logger } from '@nestjs/common';
import { CurrentUserContext } from '../interfaces/user-context.interface';

export interface AuditLogPayload {
  action: string;
  resource: string;
  resourceId?: string;
  userContext?: CurrentUserContext;
  previousState?: any;
  newState?: any;
  metadata?: Record<string, any>;
  timestamp?: string;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger('AuditService');

  async log(payload: AuditLogPayload): Promise<void> {
    const entry = {
      ...payload,
      timestamp: payload.timestamp ?? new Date().toISOString(),
    };

    const actor =
      payload.userContext?.userId ||
      payload.userContext?.email ||
      'ANONYMOUS_USER';
    const ip = payload.userContext?.ipAddress || 'UNKNOWN_IP';

    this.logger.log(
      `AUDIT [${entry.action}] on resource ${entry.resource}${entry.resourceId ? `:${entry.resourceId}` : ''} | Actor: ${actor} (IP: ${ip}) | Data: ${JSON.stringify(
        {
          previousState: entry.previousState,
          newState: entry.newState,
          metadata: entry.metadata,
        },
      )}`,
    );
  }
}
