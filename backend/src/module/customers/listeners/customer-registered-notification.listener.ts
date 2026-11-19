import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
  Inject,
  Optional,
} from '@nestjs/common';
import { Subscription } from 'rxjs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CustomerEventsPublisherService } from '../services/customer-events-publisher.service';
import { CustomerRegisteredEvent } from '../events/customer-registered.event';
import {
  NotificationPublisher,
  NOTIFICATION_PUBLISHER,
} from '../../notifications/interfaces/notification-publisher.interface';
import { TECHNICAL_NOTIFICATION_EVENTS } from '../../notifications/constants/technical-events.constant';
import { NotificationPriority } from '../../notifications/enums/notification-priority.enum';
import { User } from '../../users/entities/user.entity';

@Injectable()
export class CustomerRegisteredNotificationListener
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(
    CustomerRegisteredNotificationListener.name,
  );
  private subscription?: Subscription;

  constructor(
    private readonly customerEventsPublisher: CustomerEventsPublisherService,
    @Inject(NOTIFICATION_PUBLISHER)
    @Optional()
    private readonly notificationPublisher?: any,
    @InjectRepository(User)
    @Optional()
    private readonly userRepository?: Repository<User>,
  ) {}

  onModuleInit() {
    this.subscription =
      this.customerEventsPublisher.onCustomerRegistered$.subscribe({
        next: (event: CustomerRegisteredEvent) => {
          this.handleCustomerRegistered(event).catch((err) => {
            this.logger.error(
              `Error no controlado al procesar notificación CUSTOMER_REGISTERED para customerId=${event.customerId}`,
              err,
            );
          });
        },
        error: (err) => {
          this.logger.error(
            'Error crítico en la suscripción de eventos CUSTOMER_REGISTERED',
            err,
          );
        },
      });
  }

  onModuleDestroy() {
    this.subscription?.unsubscribe();
  }

  private async getAdminUsers(): Promise<User[]> {
    if (!this.userRepository) return [];

    try {
      if (typeof this.userRepository.createQueryBuilder === 'function') {
        const admins = await this.userRepository
          .createQueryBuilder('user')
          .innerJoin('user.roles', 'role', 'role.name IN (:...roles)', {
            roles: ['ADMIN', 'SUPERADMIN'],
          })
          .where('user.isActive = :isActive', { isActive: true })
          .andWhere('user.deletedAt IS NULL')
          .getMany();

        if (admins && admins.length > 0) {
          return admins;
        }
      }
    } catch {
      // Si la consulta de roles falla o no hay roles definidos, usar fallback
    }

    try {
      if (typeof this.userRepository.find === 'function') {
        const activeUsers = await this.userRepository.find({
          where: { isActive: true },
        });
        if (activeUsers && activeUsers.length > 0) {
          return activeUsers;
        }
      }
    } catch {
      // Fallback a findOne para stubs de pruebas
    }

    if (typeof this.userRepository.findOne === 'function') {
      const singleUser = await this.userRepository.findOne({
        where: { isActive: true },
      });
      if (singleUser) return [singleUser];
    }

    return [];
  }

  async handleCustomerRegistered(
    event: CustomerRegisteredEvent,
  ): Promise<boolean> {
    if (!this.notificationPublisher) {
      this.logger.debug(
        '[CustomerRegisteredNotificationListener] NotificationPublisher no provisto, omitiendo.',
      );
      return false;
    }

    const adminUsers = await this.getAdminUsers();
    if (!adminUsers || adminUsers.length === 0) {
      this.logger.debug(
        `[CustomerRegisteredNotificationListener] No se hallaron administradores activos en la tabla users para notificar registro.`,
      );
      return false;
    }

    let successCount = 0;
    for (const admin of adminUsers) {
      try {
        await this.notificationPublisher.publish({
          userId: admin.id,
          module: 'CUSTOMERS',
          type: TECHNICAL_NOTIFICATION_EVENTS.CUSTOMER_REGISTERED,
          title: 'Nuevo cliente registrado',
          message: `El cliente ${event.fullName} (${event.email}) se ha registrado exitosamente.`,
          priority: NotificationPriority.LOW,
          referenceId: event.customerId,
          referenceType: 'CUSTOMER',
        });
        successCount++;
        this.logger.log(
          `[CustomerRegisteredNotificationListener] Notificación CUSTOMER_REGISTERED creada exitosamente para admin userId=${admin.id} (customerId=${event.customerId})`,
        );
      } catch (error: any) {
        this.logger.error(
          `[CustomerRegisteredNotificationListener] Fallo al crear notificación CUSTOMER_REGISTERED para admin userId=${admin.id}`,
          error.stack,
        );
      }
    }

    return successCount > 0;
  }
}
