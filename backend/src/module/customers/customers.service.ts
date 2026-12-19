import { randomUUID } from 'node:crypto';
import {
  Injectable,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
  BadRequestException,
  UnauthorizedException,
  Optional,
  Logger,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository, EntityManager } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { Response } from 'express';
import { Customer } from './entities/customer.entity';
import { CustomerAddress } from './entities/customer-address.entity';
import { CustomerFavorite } from './entities/customer-favorite.entity';
import { EcommerceAuthSession } from './entities/ecommerce-auth-session.entity';
import { Order } from '../orders/entities/order.entity';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { CustomerFavoritesService } from './customer-favorites.service';
import { LocationsService } from '../locations/locations.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { HashService } from '../auth/services/hash.service';
import { EcommerceRegisterDto } from './dto/ecommerce-register.dto';
import { CustomerProfileResponseDto } from './dto/customer-profile-response.dto';
import { UpdateCustomerProfileDto } from './dto/update-customer-profile.dto';
import { CreateCustomerAddressDto } from './dto/create-customer-address.dto';
import { UpdateCustomerAddressDto } from './dto/update-customer-address.dto';
import { plainToInstance } from 'class-transformer';
import {
  SESSION_ABSOLUTE_MAX_TTL_SECONDS,
  COOKIE_TTL_SHORT,
  COOKIE_TTL_LONG_SECONDS,
  REFRESH_TOKEN_COOKIE_PATH,
  REFRESH_TOKEN_COOKIE_NAME,
  buildRefreshTokenCookieOptions,
  hashToken,
  RefreshTokenCookieConfig,
} from './constants/ecommerce-auth.constant';

import { CustomerEventsPublisherService } from './services/customer-events-publisher.service';
import { CustomerRegisteredEvent } from './events/customer-registered.event';
import { LegalAcceptanceService } from '../legal/services/legal-acceptance.service';

@Injectable()
export class CustomersService {
  private readonly logger = new Logger(CustomersService.name);
  constructor(
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    @InjectRepository(CustomerAddress)
    private readonly addressRepository: Repository<CustomerAddress>,
    @InjectRepository(EcommerceAuthSession)
    private readonly sessionRepository: Repository<EcommerceAuthSession>,
    private readonly locationsService: LocationsService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly hashService: HashService,
    @Optional()
    private readonly eventsPublisher?: CustomerEventsPublisherService,
    @Optional()
    @Inject(forwardRef(() => CustomerFavoritesService))
    private readonly favoritesService?: CustomerFavoritesService,
    @Optional()
    private readonly legalAcceptanceService?: LegalAcceptanceService,
  ) {}

  /**
   * Helper to normalize email before checking.
   */
  private normalizeEmail(email: string): string {
    return email ? email.trim().toLowerCase() : '';
  }

  /**
   * Helper to normalize DUI before checking.
   */
  private normalizeDui(dui: string): string {
    if (!dui) return '';
    let cleaned = dui.replace(/[^\d]/g, '');
    if (cleaned.length === 9) {
      cleaned = `${cleaned.substring(0, 8)}-${cleaned.charAt(8)}`;
    }
    return cleaned;
  }

  /**
   * Validates email and DUI uniqueness for active customers.
   * If any exists, throws ConflictException with a specific business code.
   */
  async validateUniqueness(
    email: string,
    dui: string,
    excludeId?: string,
  ): Promise<void> {
    const normalizedEmail = this.normalizeEmail(email);
    const normalizedDui = this.normalizeDui(dui);

    // 1. Check active email uniqueness
    if (normalizedEmail) {
      const emailQuery = this.customerRepository
        .createQueryBuilder('customer')
        .where('LOWER(customer.email) = :email', { email: normalizedEmail })
        .andWhere('customer.deleted_at IS NULL');

      if (excludeId) {
        emailQuery.andWhere('customer.id != :excludeId', { excludeId });
      }

      const emailExists = await emailQuery.getOne();
      if (emailExists) {
        throw new ConflictException({
          code: 'EMAIL_ALREADY_EXISTS',
          message:
            'El correo electrónico ya está registrado por otro cliente activo',
          details: { email: normalizedEmail },
        });
      }
    }

    // 2. Check active DUI uniqueness
    if (normalizedDui) {
      const duiQuery = this.customerRepository
        .createQueryBuilder('customer')
        .where('customer.dui = :dui', { dui: normalizedDui })
        .andWhere('customer.deleted_at IS NULL');

      if (excludeId) {
        duiQuery.andWhere('customer.id != :excludeId', { excludeId });
      }

      const duiExists = await duiQuery.getOne();
      if (duiExists) {
        throw new ConflictException({
          code: 'DUI_ALREADY_EXISTS',
          message: 'El DUI ya está registrado por otro cliente activo',
          details: { dui: normalizedDui },
        });
      }
    }
  }

  private mapUniqueCustomerConstraintError(
    error: any,
    email: string,
    dui: string,
  ): never {
    const pgCode = error?.code ?? error?.driverError?.code;
    if (pgCode === '23505') {
      const constraint = String(
        error?.constraint ?? error?.driverError?.constraint ?? '',
      ).toLowerCase();
      const detail = String(
        error?.detail ?? error?.driverError?.detail ?? '',
      ).toLowerCase();
      if (constraint.includes('dui') || detail.includes('(dui)')) {
        throw new ConflictException({
          code: 'DUI_ALREADY_EXISTS',
          message: 'El DUI ya está registrado por otro cliente activo',
          details: { dui: this.normalizeDui(dui) },
        });
      }
      throw new ConflictException({
        code: 'EMAIL_ALREADY_EXISTS',
        message:
          'El correo electrónico ya está registrado por otro cliente activo',
        details: { email: this.normalizeEmail(email) },
      });
    }
    throw error;
  }

  async create(data: Partial<Customer>): Promise<Customer> {
    await this.validateUniqueness(data.email || '', data.dui || '');

    if (data.totalSpent !== undefined && Number(data.totalSpent) < 0) {
      throw new UnprocessableEntityException({
        code: 'INVALID_TOTAL_SPENT',
        message: 'El total gastado (totalSpent) no puede ser menor que cero',
      });
    }

    if (data.totalOrders !== undefined && data.totalOrders < 0) {
      throw new UnprocessableEntityException({
        code: 'INVALID_TOTAL_ORDERS',
        message:
          'El total de órdenes (totalOrders) no puede ser menor que cero',
      });
    }

    const customer = this.customerRepository.create(data);
    return await this.customerRepository.save(customer);
  }

  /**
   * Registro transaccional de un nuevo cliente comprador (Customer + dirección principal + sesión de autenticación).
   */
  async register(
    dto: EcommerceRegisterDto,
    userAgent?: string,
    ipHash?: string,
    rawIp?: string,
  ): Promise<{
    customer: Customer;
    accessToken: string;
    rawRefreshToken: string;
    cookieMaxAge: number | undefined;
  }> {
    // 0. Validar aceptaciones legales obligatorias contra versiones vigentes de CMS (BE-02)
    if (this.legalAcceptanceService) {
      await this.legalAcceptanceService.validateAcceptances(
        dto.legalAcceptances,
      );
    }

    // 1. Normalizar y validar unicidad de email y DUI
    await this.validateUniqueness(dto.email, dto.dui);

    // 2. Validar que el par departamento-distrito sea válido
    await this.locationsService.validateDepartmentDistrict(
      dto.departmentId,
      dto.districtId,
    );

    // 3. Hashear la contraseña utilizando HashService
    const hashedPassword = await this.hashService.hashPassword(dto.password);

    const effectiveAddress = dto.address || dto.addressLine;
    if (!effectiveAddress) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'La dirección detallada (address) es obligatoria',
      });
    }

    let result: {
      customer: Customer;
      accessToken: string;
      rawRefreshToken: string;
      cookieMaxAge: number | undefined;
    };
    try {
      result = await this.customerRepository.manager.transaction(
        async (manager) => {
          const customer = manager.create(Customer, {
            fullName: dto.fullName,
            email: dto.email,
            dui: dto.dui,
            phone: dto.phone,
            passwordHash: hashedPassword,
            isActive: true,
            totalSpent: 0,
            totalOrders: 0,
            lastOrderAt: null,
          });

          const savedCustomer = await manager.save(Customer, customer);

          // Crear dirección principal (isDefault = true, label = 'Casa')
          const address = manager.create(CustomerAddress, {
            customerId: savedCustomer.id,
            departmentId: Number(dto.departmentId),
            districtId: Number(dto.districtId),
            city: dto.city || null,
            addressLine: effectiveAddress,
            label: 'Casa',
            isDefault: true,
          });

          await manager.save(CustomerAddress, address);

          // Guardar aceptaciones legales en la misma transacción (BE-02)
          if (this.legalAcceptanceService && dto.legalAcceptances) {
            await this.legalAcceptanceService.recordCustomerAcceptances(
              savedCustomer.id,
              dto.legalAcceptances,
              rawIp,
              userAgent,
              manager,
            );
          }

          // Crear sesión de autenticación en la misma transacción
          const refreshSecret =
            this.configService.get<string>('JWT_REFRESH_SECRET') ||
            this.configService.get<string>('JWT_SECRET') ||
            'default_secret';

          const rawRefreshToken = await this.jwtService.signAsync(
            {
              sub: savedCustomer.id,
              type: 'refresh',
              ver: savedCustomer.credentialVersion ?? 0,
              jti: randomUUID(),
            },
            {
              secret: refreshSecret,
              expiresIn: SESSION_ABSOLUTE_MAX_TTL_SECONDS,
            },
          );

          const tokenHash = hashToken(rawRefreshToken);
          const expiresAt = new Date(
            Date.now() + SESSION_ABSOLUTE_MAX_TTL_SECONDS * 1000,
          );

          const session = manager.create(EcommerceAuthSession, {
            customerId: savedCustomer.id,
            refreshTokenHash: tokenHash,
            expiresAt,
            rememberMe: false,
            revokedAt: null,
            lastUsedAt: null,
            userAgent: userAgent || null,
            ipHash: ipHash || null,
          });

          await manager.save(EcommerceAuthSession, session);

          // Generar el Access Token con duración fija de 15 minutos (900s)
          const accessToken = await this.generateAccessToken(savedCustomer);

          // rememberMe es false por defecto en el registro
          const cookieMaxAge = COOKIE_TTL_SHORT;

          return {
            customer: savedCustomer,
            accessToken,
            rawRefreshToken,
            cookieMaxAge,
          };
        },
      );
    } catch (error: any) {
      this.mapUniqueCustomerConstraintError(error, dto.email, dto.dui);
    }

    if (result?.customer && this.eventsPublisher) {
      this.eventsPublisher.publishCustomerRegistered(
        new CustomerRegisteredEvent({
          customerId: result.customer.id,
          fullName: result.customer.fullName,
          email: result.customer.email,
        }),
      );
    }

    return result;
  }

  /**
   * Actualiza un cliente validando unicidad a nivel de negocio.
   */
  async update(id: string, data: Partial<Customer>): Promise<Customer> {
    const customer = await this.customerRepository.findOne({
      where: { id },
    });

    if (!customer) {
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: `No se encontró el cliente con id ${id}`,
      });
    }

    const emailToCheck = data.email !== undefined ? data.email : customer.email;
    const duiToCheck = data.dui !== undefined ? data.dui : customer.dui;
    await this.validateUniqueness(emailToCheck, duiToCheck, id);

    const totalSpentToCheck =
      data.totalSpent !== undefined ? data.totalSpent : customer.totalSpent;
    const totalOrdersToCheck =
      data.totalOrders !== undefined ? data.totalOrders : customer.totalOrders;

    if (Number(totalSpentToCheck) < 0) {
      throw new UnprocessableEntityException({
        code: 'INVALID_TOTAL_SPENT',
        message: 'El total gastado (totalSpent) no puede ser menor que cero',
      });
    }

    if (totalOrdersToCheck < 0) {
      throw new UnprocessableEntityException({
        code: 'INVALID_TOTAL_ORDERS',
        message:
          'El total de órdenes (totalOrders) no puede ser menor que cero',
      });
    }

    Object.assign(customer, data);
    return await this.customerRepository.save(customer);
  }

  /**
   * Busca todos los clientes activos.
   */
  async findAll(): Promise<Customer[]> {
    return await this.customerRepository.find();
  }

  /**
   * Busca un cliente por id.
   */
  async findOne(id: string): Promise<Customer> {
    const customer = await this.customerRepository.findOne({
      where: { id },
      relations: ['addresses', 'addresses.department', 'addresses.district'],
    });
    if (!customer) {
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'El cliente solicitado no existe',
      });
    }
    if (customer.addresses) {
      customer.addresses.sort((a, b) => {
        if (a.isDefault && !b.isDefault) return -1;
        if (!a.isDefault && b.isDefault) return 1;
        return a.createdAt.getTime() - b.createdAt.getTime();
      });
    }
    return customer;
  }

  async getMyProfile(
    customerId: string,
    cachedUser?: Partial<Customer> & { customerId?: string; fullName?: string },
  ): Promise<CustomerProfileResponseDto> {
    if (!customerId) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Identificador de cliente no provisto en el token de acceso.',
      });
    }

    // 1. Optimización: Si la estrategia Auth ya cargó los campos requeridos en la misma petición,
    // evitamos hacer una consulta adicional a la base de datos.
    if (
      cachedUser &&
      (cachedUser.id === customerId || cachedUser.customerId === customerId) &&
      cachedUser.email &&
      cachedUser.phone
    ) {
      const dto = new CustomerProfileResponseDto();
      dto.id = cachedUser.id ?? customerId;
      dto.name = cachedUser.fullName ?? '';
      dto.fullName = cachedUser.fullName;
      dto.email = cachedUser.email;
      dto.phone = cachedUser.phone;
      dto.dui = cachedUser.dui ?? null;
      dto.role = 'cliente';
      dto.createdAt = cachedUser.createdAt ?? null;

      return plainToInstance(CustomerProfileResponseDto, dto, {
        excludeExtraneousValues: false,
      });
    }

    // 2. Consulta con proyección mínima en caso de que falten campos en memoria
    const customer = await this.customerRepository.findOne({
      where: { id: customerId, deletedAt: IsNull() },
      select: [
        'id',
        'fullName',
        'email',
        'phone',
        'dui',
        'isActive',
        'createdAt',
      ],
    });

    if (!customer) {
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'No se encontró la cuenta del cliente asociada al token.',
      });
    }

    if (!customer.isActive) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_DISABLED',
        message: 'La cuenta del cliente se encuentra inactiva o deshabilitada.',
      });
    }

    const dto = new CustomerProfileResponseDto();
    dto.id = customer.id;
    dto.name = customer.fullName;
    dto.fullName = customer.fullName;
    dto.email = customer.email;
    dto.phone = customer.phone;
    dto.dui = customer.dui ?? null;
    dto.role = 'cliente';
    dto.createdAt = customer.createdAt;

    return plainToInstance(CustomerProfileResponseDto, dto, {
      excludeExtraneousValues: false,
    });
  }

  async updateMyProfile(
    customerId: string,
    dto: UpdateCustomerProfileDto,
  ): Promise<CustomerProfileResponseDto> {
    if (!customerId) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Identificador de cliente no provisto en el token de acceso.',
      });
    }

    const customer = await this.customerRepository.findOne({
      where: { id: customerId, deletedAt: IsNull() },
    });

    if (!customer) {
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'No se encontró la cuenta de cliente a actualizar.',
      });
    }

    if (!customer.isActive) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_DISABLED',
        message: 'La cuenta del cliente se encuentra inactiva o deshabilitada.',
      });
    }

    let hasChanges = false;

    // 1. Actualización de nombre (resuelto desde dto.name o dto.fullName)
    const newName = dto.getResolvedName
      ? dto.getResolvedName()
      : (dto.name ?? dto.fullName);
    if (newName !== undefined && newName !== null) {
      const normalizedName = newName.trim();
      if (normalizedName.length > 0 && normalizedName !== customer.fullName) {
        customer.fullName = normalizedName;
        hasChanges = true;
      }
    }

    // 2. Actualización de teléfono salvadoreño
    if (dto.phone !== undefined && dto.phone !== null) {
      let normalizedPhone = dto.phone.trim();
      const cleanedDigits = normalizedPhone.replace(/[^\d+]/g, '');
      if (/^\d{8}$/.test(cleanedDigits)) {
        normalizedPhone = `+503${cleanedDigits}`;
      } else {
        normalizedPhone = cleanedDigits;
      }

      if (normalizedPhone !== customer.phone) {
        customer.phone = normalizedPhone;
        hasChanges = true;
      }
    }

    let savedCustomer = customer;
    if (hasChanges) {
      savedCustomer = await this.customerRepository.save(customer);
    }

    const responseDto = new CustomerProfileResponseDto();
    responseDto.id = savedCustomer.id;
    responseDto.name = savedCustomer.fullName;
    responseDto.fullName = savedCustomer.fullName;
    responseDto.email = savedCustomer.email;
    responseDto.phone = savedCustomer.phone;
    responseDto.dui = savedCustomer.dui ?? null;
    responseDto.role = 'cliente';
    responseDto.createdAt = savedCustomer.createdAt;

    return plainToInstance(CustomerProfileResponseDto, responseDto, {
      excludeExtraneousValues: false,
    });
  }

  /**
   * Obtiene todas las direcciones activas del cliente autenticado,
   * ordenadas con la dirección predeterminada primero (isDefault: DESC) y luego
   * por fecha de creación más reciente (createdAt: DESC) para máxima estabilidad.
   * Retorna [] si no existen direcciones registradas.
   */
  async findAllByCustomer(customerId: string): Promise<CustomerAddress[]> {
    return await this.addressRepository.find({
      where: { customerId, deletedAt: IsNull() },
      relations: ['department', 'district'],
      order: {
        isDefault: 'DESC',
        createdAt: 'DESC',
        id: 'ASC',
      },
    });
  }

  /**
   * Alias de findAllByCustomer para compatibilidad con código existente.
   */
  async getAddresses(customerId: string): Promise<CustomerAddress[]> {
    return await this.findAllByCustomer(customerId);
  }

  /**
   * Desmarca la dirección principal activa anterior para el cliente en el manager dado.
   */
  private async clearDefaultAddress(
    manager: EntityManager,
    customerId: string,
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(CustomerAddress)
      .set({ isDefault: false })
      .where(
        'customer_id = :customerId AND is_default = true AND deleted_at IS NULL',
        { customerId },
      )
      .execute();
  }

  /**
   * Crea una dirección asociada a un cliente, validando el par department-district.
   */
  async createAddress(
    customerId: string,
    data: CreateCustomerAddressDto | any,
  ): Promise<CustomerAddress> {
    const customer = await this.findOne(customerId);

    if (!data.departmentId || !data.districtId) {
      throw new BadRequestException('departmentId y districtId son requeridos');
    }

    // Validar el par departamento-distrito usando LocationsService
    await this.locationsService.validateDepartmentDistrict(
      data.departmentId,
      data.districtId,
    );

    const resolvedLabel =
      typeof data.getResolvedLabel === 'function'
        ? data.getResolvedLabel()
        : data.alias || data.label || 'Principal';

    return await this.customerRepository.manager.transaction(
      async (manager) => {
        // Contar direcciones activas (no borradas)
        const activeAddressCount = await manager.count(CustomerAddress, {
          where: { customerId, deletedAt: IsNull() },
        });

        // Si es la primera dirección activa o el DTO solicita isDefault = true, marcar como principal
        const isDefault = activeAddressCount === 0 || data.isDefault === true;

        if (isDefault) {
          // Desmarcar principal anterior
          await this.clearDefaultAddress(manager, customerId);
        }

        const address = manager.create(CustomerAddress, {
          departmentId: data.departmentId,
          districtId: data.districtId,
          city: data.city,
          addressLine: data.addressLine,
          label: resolvedLabel,
          recipientName: data.recipientName ?? null,
          phone: data.phone ?? null,
          reference: data.reference ?? null,
          customerId: customer.id,
          isDefault,
        });

        const savedAddress = await manager.save(CustomerAddress, address);

        // Recargar con relaciones
        const reloaded = await manager.findOne(CustomerAddress, {
          where: { id: savedAddress.id },
          relations: ['department', 'district'],
        });

        return reloaded || savedAddress;
      },
    );
  }

  /**
   * Actualiza una dirección existente validando el par department-district si cambia.
   */
  async updateAddress(
    customerId: string,
    addressId: string,
    data: UpdateCustomerAddressDto | any,
  ): Promise<CustomerAddress> {
    const address = await this.addressRepository.findOne({
      where: { id: addressId, customerId },
    });

    if (!address) {
      throw new NotFoundException({
        code: 'ADDRESS_NOT_FOUND',
        message: `No se encontró la dirección con id ${addressId} para el cliente`,
      });
    }

    const deptId =
      data.departmentId !== undefined
        ? data.departmentId
        : address.departmentId;
    const distId =
      data.districtId !== undefined ? data.districtId : address.districtId;

    if (data.departmentId !== undefined || data.districtId !== undefined) {
      // Re-validar par departamento-distrito si uno de ellos cambia
      await this.locationsService.validateDepartmentDistrict(deptId, distId);
    }

    return await this.customerRepository.manager.transaction(
      async (manager) => {
        // Si cambia a isDefault = true
        if (data.isDefault === true) {
          await this.clearDefaultAddress(manager, customerId);
        }

        if (data.departmentId !== undefined)
          address.departmentId = data.departmentId;
        if (data.districtId !== undefined) address.districtId = data.districtId;
        if (data.city !== undefined) address.city = data.city;
        if (data.addressLine !== undefined)
          address.addressLine = data.addressLine;
        if (data.isDefault !== undefined) {
          if (data.isDefault === false && address.isDefault) {
            const activeAddressCount = await manager.count(CustomerAddress, {
              where: { customerId, deletedAt: IsNull() },
            });
            // Si es la única dirección activa, no se desmarca como default
            address.isDefault = activeAddressCount > 1 ? false : true;
          } else {
            address.isDefault = data.isDefault;
          }
        }
        if (data.recipientName !== undefined)
          address.recipientName = data.recipientName;
        if (data.phone !== undefined) address.phone = data.phone;
        if (data.reference !== undefined) address.reference = data.reference;

        const resolvedLabel =
          typeof data.getResolvedLabel === 'function'
            ? data.getResolvedLabel()
            : data.alias !== undefined
              ? data.alias
              : data.label;
        if (resolvedLabel !== undefined) {
          address.label = resolvedLabel;
        }

        const saved = await manager.save(CustomerAddress, address);

        const reloaded = await manager.findOne(CustomerAddress, {
          where: { id: saved.id },
          relations: ['department', 'district'],
        });

        return reloaded || saved;
      },
    );
  }

  /**
   * Establece una dirección como principal dentro de una transacción.
   */
  async setDefaultAddress(
    customerId: string,
    addressId: string,
  ): Promise<CustomerAddress> {
    // 1. Validar que la dirección solicitada exista, pertenezca al cliente y no esté eliminada.
    const targetAddress = await this.addressRepository.findOne({
      where: { id: addressId, customerId },
      relations: ['department', 'district'],
    });

    if (!targetAddress) {
      throw new NotFoundException({
        code: 'ADDRESS_NOT_FOUND',
        message: `No se encontró la dirección con id ${addressId} para el cliente`,
      });
    }

    // 2. Operación idempotente si ya era la dirección principal activa
    if (targetAddress.isDefault) {
      return targetAddress;
    }

    // 3. Ejecutar dentro de una transacción para asegurar consistencia
    return await this.customerRepository.manager.transaction(
      async (transactionalEntityManager) => {
        // Desmarcar la dirección principal actual
        await this.clearDefaultAddress(transactionalEntityManager, customerId);

        // Marcar la nueva dirección como principal
        targetAddress.isDefault = true;
        const saved = await transactionalEntityManager.save(
          CustomerAddress,
          targetAddress,
        );

        const reloaded = await transactionalEntityManager.findOne(
          CustomerAddress,
          {
            where: { id: saved.id },
            relations: ['department', 'district'],
          },
        );

        return reloaded || saved;
      },
    );
  }

  /**
   * Elimina una dirección utilizando soft delete. Si era la dirección principal,
   * reasigna automáticamente otra dirección activa del cliente como principal con
   * criterio determinístico (la más reciente: createdAt DESC, id ASC) en la misma transacción.
   */
  async removeAddress(
    customerId: string,
    addressId: string,
  ): Promise<{
    deletedAddressId: string;
    newDefaultAddress: CustomerAddress | null;
  }> {
    // 1. Validar que la dirección pertenezca al cliente solicitado antes de eliminarla.
    const address = await this.addressRepository.findOne({
      where: { id: addressId, customerId },
    });

    if (!address) {
      throw new NotFoundException({
        code: 'ADDRESS_NOT_FOUND',
        message: `No se encontró la dirección con id ${addressId} para el cliente`,
      });
    }

    // 2. Ejecutar la operación dentro de una transacción.
    return await this.customerRepository.manager.transaction(
      async (transactionalEntityManager) => {
        // Marcar la dirección como eliminada (soft delete)
        await transactionalEntityManager.softDelete(CustomerAddress, addressId);

        let newDefaultAddress: CustomerAddress | null = null;

        // Si la dirección eliminada era la principal, reasignar otra dirección activa con criterio determinístico
        if (address.isDefault) {
          const remainingAddress = await transactionalEntityManager.findOne(
            CustomerAddress,
            {
              where: { customerId, deletedAt: IsNull() },
              relations: ['department', 'district'],
              order: { createdAt: 'DESC', id: 'ASC' },
            },
          );

          if (remainingAddress) {
            remainingAddress.isDefault = true;
            newDefaultAddress = await transactionalEntityManager.save(
              CustomerAddress,
              remainingAddress,
            );
          }
        }

        return {
          deletedAddressId: addressId,
          newDefaultAddress,
        };
      },
    );
  }

  /**
   * Genera el access token JWT para un cliente con duración fija de 900 segundos (15 minutos).
   */
  async generateAccessToken(customer: Customer): Promise<string> {
    const payload = {
      sub: customer.id,
      email: customer.email,
      role: 'CUSTOMER',
      type: 'access',
      ver: customer.credentialVersion ?? 0,
    };

    const secret =
      this.configService.get<string>('JWT_SECRET') || 'default_secret';
    return this.jwtService.signAsync(payload, {
      secret,
      expiresIn: 900,
    });
  }

  /**
   * Genera un refresh token JWT, calcula su hash y lo persiste como sesión en BD.
   * La sesión siempre expira a las 24 horas desde su creación (duración absoluta máxima).
   * rememberMe solo controla si la cookie persiste al cerrar el navegador.
   *
   * @param customerId - ID del cliente.
   * @param rememberMe - Si es true, la cookie persiste 24h en el navegador; si es false, es cookie de sesión.
   * @param userAgent - User-Agent de la petición (informativo).
   * @param ipHash - Hash SHA-256 de la IP del cliente.
   * @returns El refresh token en texto plano y la configuración de cookie.
   */
  async issueRefreshToken(
    customerId: string,
    rememberMe: boolean,
    userAgent?: string,
    ipHash?: string,
    expectedVersion?: number,
  ): Promise<{ rawToken: string; cookieMaxAge: number | undefined }> {
    const refreshSecret =
      this.configService.get<string>('JWT_REFRESH_SECRET') ||
      this.configService.get<string>('JWT_SECRET') ||
      'default_secret';
    return this.sessionRepository.manager.transaction(async (manager) => {
      // Serializes new sessions against password reset on the same customer.
      const customer = await manager.getRepository(Customer).findOne({
        where: { id: customerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !customer ||
        !customer.isActive ||
        customer.deletedAt ||
        (expectedVersion !== undefined &&
          (customer.credentialVersion ?? 0) !== expectedVersion)
      ) {
        throw new UnauthorizedException({
          code: 'SESSION_EXPIRED_OR_REVOKED',
          message: 'La sesión ya no es válida',
        });
      }
      const rawToken = await this.jwtService.signAsync(
        {
          sub: customerId,
          type: 'refresh',
          ver: customer.credentialVersion ?? 0,
          jti: randomUUID(),
        },
        { secret: refreshSecret, expiresIn: SESSION_ABSOLUTE_MAX_TTL_SECONDS },
      );
      await manager.getRepository(EcommerceAuthSession).save(
        manager.getRepository(EcommerceAuthSession).create({
          customerId,
          refreshTokenHash: hashToken(rawToken),
          expiresAt: new Date(
            Date.now() + SESSION_ABSOLUTE_MAX_TTL_SECONDS * 1000,
          ),
          rememberMe: Boolean(rememberMe),
          revokedAt: null,
          lastUsedAt: null,
          userAgent: userAgent || null,
          ipHash: ipHash || null,
        }),
      );
      return {
        rawToken,
        cookieMaxAge: rememberMe ? COOKIE_TTL_LONG_SECONDS : COOKIE_TTL_SHORT,
      };
    });
  }

  /**
   * Valida que una sesión sea elegible para refresh.
   * - La sesión debe existir.
   * - No debe estar revocada.
   * - No debe haber superado su duración absoluta máxima (expiresAt).
   *
   * @returns La sesión válida si pasa todas las verificaciones.
   */
  async validateSessionForRefresh(
    refreshToken: string,
  ): Promise<EcommerceAuthSession> {
    const tokenHash = hashToken(refreshToken);

    const session = await this.sessionRepository.findOne({
      where: { refreshTokenHash: tokenHash, revokedAt: IsNull() },
    });

    if (!session) {
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED_OR_REVOKED',
        message: 'La sesión ha expirado o ya no es válida',
      });
    }

    // Verificar duración absoluta máxima de 24 horas
    if (new Date() >= session.expiresAt) {
      // Revocar la sesión expirada
      session.revokedAt = new Date();
      await this.sessionRepository.save(session);

      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED_OR_REVOKED',
        message: 'La sesión ha expirado o ya no es válida',
      });
    }

    return session;
  }
  /**
   * Rota el refresh token de una sesión existente.
   * - Valida la sesión (existencia, revocación, expiración absoluta).
   * - Genera un nuevo refresh token JWT.
   * - Actualiza refreshTokenHash y lastUsedAt en la sesión existente.
   * - NO extiende expiresAt (respeta la duración absoluta máxima de 24h).
   * - El token original queda inutilizable tras la rotación.
   *
   * @returns Nuevo token en texto plano y tiempo restante de la sesión para la cookie.
   */
  async rotateRefreshToken(currentRefreshToken: string): Promise<{
    rawToken: string;
    cookieMaxAge: number | undefined;
    customerId: string;
    credentialVersion: number;
  }> {
    const currentHash = hashToken(currentRefreshToken);
    const refreshSecret =
      this.configService.get<string>('JWT_REFRESH_SECRET') ||
      this.configService.get<string>('JWT_SECRET') ||
      'default_secret';

    return this.sessionRepository.manager.transaction(async (manager) => {
      // Discover customer then re-check under Customer -> Session row locks, same order as reset.
      const located = await manager
        .getRepository(EcommerceAuthSession)
        .findOne({
          where: { refreshTokenHash: currentHash },
        });

      if (!located) {
        throw new UnauthorizedException({
          code: 'SESSION_EXPIRED_OR_REVOKED',
          message: 'La sesión ha expirado o ya no es válida',
        });
      }

      const customer = await manager.getRepository(Customer).findOne({
        where: { id: located.customerId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!customer || !customer.isActive || customer.deletedAt) {
        throw new UnauthorizedException({
          code: 'SESSION_EXPIRED_OR_REVOKED',
          message: 'La sesión ha expirado o ya no es válida',
        });
      }

      const session = await manager
        .getRepository(EcommerceAuthSession)
        .findOne({
          where: { id: located.id },
          lock: { mode: 'pessimistic_write' },
        });

      if (
        !session ||
        session.revokedAt ||
        session.refreshTokenHash !== currentHash ||
        session.expiresAt.getTime() <= Date.now()
      ) {
        throw new UnauthorizedException({
          code: 'SESSION_EXPIRED_OR_REVOKED',
          message: 'La sesión ha expirado o ya no es válida',
        });
      }

      let tokenVer: number | undefined;
      try {
        if (typeof this.jwtService.decode === 'function') {
          const decoded: any = this.jwtService.decode(currentRefreshToken);
          if (
            decoded &&
            typeof decoded === 'object' &&
            decoded.ver !== undefined
          ) {
            tokenVer = decoded.ver;
          }
        }
      } catch {
        // Ignorar error al decodificar token opaco o inválido
      }

      if (
        tokenVer !== undefined &&
        tokenVer !== (customer.credentialVersion ?? 0)
      ) {
        throw new UnauthorizedException({
          code: 'SESSION_EXPIRED_OR_REVOKED',
          message: 'La sesión ha expirado o ya no es válida',
        });
      }

      const remainingSeconds = Math.floor(
        (session.expiresAt.getTime() - Date.now()) / 1000,
      );

      if (remainingSeconds <= 0) {
        throw new UnauthorizedException({
          code: 'SESSION_EXPIRED_OR_REVOKED',
          message: 'La sesión ha expirado o ya no es válida',
        });
      }

      const rawToken = await this.jwtService.signAsync(
        {
          sub: session.customerId,
          type: 'refresh',
          ver: customer.credentialVersion ?? 0,
          jti: randomUUID(),
        },
        { secret: refreshSecret, expiresIn: remainingSeconds },
      );

      session.refreshTokenHash = hashToken(rawToken);
      session.lastUsedAt = new Date();
      await manager.getRepository(EcommerceAuthSession).save(session);

      const cookieMaxAge = session.rememberMe
        ? remainingSeconds
        : COOKIE_TTL_SHORT;

      return {
        rawToken,
        customerId: session.customerId,
        credentialVersion: customer.credentialVersion ?? 0,
        cookieMaxAge,
      };
    });
  }

  /**
   * Revoca una sesión específica marcando revokedAt.
   * Útil para logout o invalidación por compromiso de seguridad.
   */
  async revokeSession(refreshToken: string): Promise<void> {
    if (!refreshToken || typeof refreshToken !== 'string') {
      return;
    }
    const tokenHash = hashToken(refreshToken);
    const session = await this.sessionRepository.findOne({
      where: { refreshTokenHash: tokenHash, revokedAt: IsNull() },
    });

    if (session) {
      session.revokedAt = new Date();
      await this.sessionRepository.save(session);
    }
  }

  /**
   * Revoca todas las sesiones activas de un cliente.
   * Útil para cambio de contraseña, compromiso de cuenta o cierre de sesión global.
   */
  async revokeAllCustomerSessions(customerId: string): Promise<void> {
    await this.sessionRepository.update(
      { customerId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  /**
   * Configura la cookie segura del refresh token en la respuesta HTTP.
   */
  setRefreshTokenCookie(
    res: Response,
    rawToken: string,
    cookieMaxAge: number | undefined | RefreshTokenCookieConfig,
  ): void {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    const cookieOptions = buildRefreshTokenCookieOptions(
      cookieMaxAge,
      isProduction,
    );
    res.cookie(REFRESH_TOKEN_COOKIE_NAME, rawToken, cookieOptions);
  }

  /**
   * Limpia la cookie HttpOnly del refresh token utilizando la misma configuración
   * (Path, SameSite, Secure) con la que fue emitida, garantizando logout en el cliente.
   */
  clearRefreshTokenCookie(res: Response): void {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    const clearOptions = {
      httpOnly: true,
      sameSite: 'lax' as const,
      path: REFRESH_TOKEN_COOKIE_PATH,
      secure: isProduction,
    };

    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, clearOptions);
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, {
      ...clearOptions,
      path: '/',
    });
  }

  /**
   * Valida las credenciales de inicio de sesión de un cliente comprador.
   */
  async validateCredentials(
    email: string,
    password: string,
  ): Promise<Customer> {
    const normalizedEmail = this.normalizeEmail(email);
    const customer = await this.customerRepository.findOne({
      where: { email: normalizedEmail, deletedAt: IsNull() },
    });

    if (!customer || customer.deletedAt) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Las credenciales proporcionadas no son válidas',
      });
    }

    if (!customer.isActive) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Las credenciales proporcionadas no son válidas',
      });
    }

    const isPasswordValid = await this.hashService.comparePassword(
      password,
      customer.passwordHash,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Las credenciales proporcionadas no son válidas',
      });
    }

    return customer;
  }

  /**
   * Obtiene la lista de clientes con paginación, filtros de búsqueda y ordenación.
   * Exclusivo para administradores/backoffice.
   */
  async findAllForAdmin(
    page: number = 1,
    limit: number = 10,
    filters?: {
      search?: string;
      isActive?: boolean;
      lastOrderFrom?: Date;
      lastOrderTo?: Date;
      sortBy?: string;
      order?: 'ASC' | 'DESC';
    },
  ) {
    const queryBuilder = this.customerRepository.createQueryBuilder('customer');

    if (filters) {
      if (filters.search) {
        const normalizedSearch = filters.search.trim();
        queryBuilder.andWhere(
          '(customer.fullName ILIKE :search OR customer.email ILIKE :search)',
          { search: `%${normalizedSearch}%` },
        );
      }
      if (filters.isActive !== undefined) {
        queryBuilder.andWhere('customer.isActive = :isActive', {
          isActive: filters.isActive,
        });
      }

      // Validar coherencia del rango de fecha de última orden
      if (
        filters.lastOrderFrom &&
        filters.lastOrderTo &&
        filters.lastOrderFrom > filters.lastOrderTo
      ) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message:
            'La fecha de inicio (lastOrderFrom) no puede ser posterior a la fecha de fin (lastOrderTo)',
        });
      }

      if (filters.lastOrderFrom) {
        queryBuilder.andWhere('customer.lastOrderAt >= :lastOrderFrom', {
          lastOrderFrom: filters.lastOrderFrom,
        });
      }
      if (filters.lastOrderTo) {
        queryBuilder.andWhere('customer.lastOrderAt <= :lastOrderTo', {
          lastOrderTo: filters.lastOrderTo,
        });
      }
    }

    queryBuilder.andWhere('customer.deletedAt IS NULL');

    // Mapeo seguro mediante lista blanca
    const sortByWhitelist: Record<string, string> = {
      fullName: 'customer.fullName',
      lastOrderAt: 'customer.lastOrderAt',
      totalSpent: 'customer.totalSpent',
      totalOrders: 'customer.totalOrders',
    };

    const sortColumn =
      (filters && filters.sortBy && sortByWhitelist[filters.sortBy]) ||
      'customer.createdAt';
    const sortOrder = (filters && filters.order) || 'DESC';

    queryBuilder.orderBy(sortColumn, sortOrder);
    queryBuilder.addOrderBy('customer.id', 'ASC');

    const skip = (page - 1) * limit;
    queryBuilder.skip(skip).take(limit);

    const [customers, total] = await queryBuilder.getManyAndCount();
    const totalPages = Math.ceil(total / limit);

    return {
      customers,
      meta: {
        total,
        page,
        limit,
        totalPages,
      },
    };
  }

  /**
   * BE-FIX-FAV-12: Baja o eliminación de cuenta de cliente (Soft delete).
   * - Marca deletedAt en customer y desactiva isActive.
   * - Purga inmediatamente todas sus preferencias efímeras de favoritos sin tocar
   *   el historial legal/fiscal obligatorio de pedidos (Orders).
   * - Invalida sesiones activas de autenticación.
   * - Registra auditoría disociada sin conservar PII innecesaria.
   */
  async deleteCustomer(customerId: string): Promise<{
    success: boolean;
    message: string;
    deletedFavoritesCount: number;
  }> {
    const customer = await this.customerRepository.findOne({
      where: { id: customerId, deletedAt: IsNull() },
    });

    if (!customer) {
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'El cliente no existe o ya ha sido dado de baja',
      });
    }

    // 1. Soft delete de la entidad Customer
    await this.customerRepository.softDelete(customerId);
    customer.isActive = false;
    await this.customerRepository.save(customer);

    // 2. Invalidar sesiones activas
    await this.sessionRepository.delete({ customerId });

    // 3. Purgar favoritos efímeros garantizando que no queden referencias huérfanas
    const favResult = this.favoritesService
      ? await this.favoritesService.handleCustomerDeletion(customerId)
      : { deletedFavoritesCount: 0 };

    this.logger.log(
      `[CustomerLifecycle] Cuenta de cliente dada de baja (soft delete) para customerId=${customerId}. Sesiones e historial de favoritos purgados sin afectar órdenes obligatorias.`,
    );

    return {
      success: true,
      message: 'Cuenta de cliente eliminada correctamente',
      deletedFavoritesCount: favResult.deletedFavoritesCount,
    };
  }

  /**
   * BE-FIX-FAV-12: Restauración de cuenta de cliente previamente dada de baja.
   * - Limpia deletedAt y reactiva isActive.
   * - La lista de favoritos inicia limpia (cero favoritos residuales).
   */
  async restoreCustomer(customerId: string): Promise<Customer> {
    const customer = await this.customerRepository.findOne({
      where: { id: customerId },
      withDeleted: true,
    });

    if (!customer) {
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'El cliente especificado no existe',
      });
    }

    if (customer.deletedAt === null && customer.isActive) {
      return customer;
    }

    const conflictWhere: any[] = [];
    if (customer.email) {
      conflictWhere.push({
        id: Not(customerId),
        email: customer.email.trim().toLowerCase(),
        deletedAt: IsNull(),
      });
    }
    if (customer.dui) {
      conflictWhere.push({
        id: Not(customerId),
        dui: customer.dui.trim(),
        deletedAt: IsNull(),
      });
    }

    if (conflictWhere.length > 0) {
      const conflicting = await this.customerRepository.findOne({
        where: conflictWhere,
      });
      if (conflicting) {
        throw new ConflictException({
          code: 'CUSTOMER_EMAIL_OR_DUI_ALREADY_IN_USE',
          message:
            'No es posible restaurar la cuenta porque el correo electrónico o DUI ya está en uso por otra cuenta activa.',
        });
      }
    }

    try {
      await this.customerRepository.restore(customerId);
      customer.deletedAt = null;
      customer.isActive = true;
      return await this.customerRepository.save(customer);
    } catch (error: any) {
      if (error?.code === '23505') {
        throw new ConflictException({
          code: 'CUSTOMER_EMAIL_OR_DUI_ALREADY_IN_USE',
          message:
            'No es posible restaurar la cuenta porque el correo electrónico o DUI ya está en uso por otra cuenta activa.',
        });
      }
      throw error;
    }
  }

  async deleteMyAccount(
    customerId: string,
    currentPassword: string,
  ): Promise<{ deletedAt: string }> {
    if (
      !currentPassword ||
      typeof currentPassword !== 'string' ||
      currentPassword.trim().length === 0
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'La contraseña actual es obligatoria',
      });
    }

    const outcome = await this.customerRepository.manager.transaction(
      async (manager) => {
        const customer = await manager.findOne(Customer, {
          where: { id: customerId, deletedAt: IsNull() },
          lock: { mode: 'pessimistic_write' },
        });

        if (!customer || customer.deletedAt || !customer.isActive) {
          throw new NotFoundException({
            code: 'CUSTOMER_NOT_FOUND',
            message: 'La cuenta del cliente no existe o ya fue eliminada',
          });
        }

        const isBcryptHash = /^\$2[aby]\$/.test(customer.passwordHash || '');
        const isPasswordValid = isBcryptHash
          ? await bcrypt.compare(currentPassword, customer.passwordHash)
          : await this.hashService.comparePassword(
              currentPassword,
              customer.passwordHash,
            );

        if (!isPasswordValid) {
          throw new UnauthorizedException({
            code: 'INVALID_PASSWORD',
            message: 'La contraseña actual es incorrecta',
          });
        }

        const now = new Date();
        customer.isActive = false;
        customer.deletedAt = now;
        customer.credentialVersion = (customer.credentialVersion ?? 0) + 1;
        await manager.save(Customer, customer);

        await manager.update(
          EcommerceAuthSession,
          { customerId: customer.id, revokedAt: IsNull() },
          { revokedAt: now },
        );

        await manager.delete(CustomerFavorite, { customerId: customer.id });

        return { deletedAt: now.toISOString() };
      },
    );

    if (this.favoritesService) {
      await this.favoritesService
        .handleCustomerDeletion(customerId)
        .catch(() => undefined);
    }

    this.logger.log(
      `[CustomerSelfDelete] Auto-baja completada para customerId=${customerId}`,
    );

    return outcome;
  }
}
