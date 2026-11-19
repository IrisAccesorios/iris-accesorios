import { OmitType } from '@nestjs/swagger';
import { GetNotificationsQueryDto } from './get-notifications-query.dto';

export class GetUnreadNotificationsQueryDto extends OmitType(
  GetNotificationsQueryDto,
  ['isRead'] as const,
) {}
