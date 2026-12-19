// src/module/customers/strategies/customer-jwt.strategy.ts
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Customer } from '../entities/customer.entity';

@Injectable()
export class CustomerJwtStrategy extends PassportStrategy(
  Strategy,
  'customer-jwt',
) {
  constructor(
    configService: ConfigService,
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET') || 'default_secret',
    });
  }

  async validate(payload: any) {
    // Validar tipo de token
    if (payload.type !== 'access') {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Tipo de token inválido.',
      });
    }

    const customer = await this.customerRepository.findOne({
      where: { id: payload.sub },
    });

    if (!customer || customer.deletedAt) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Acceso no autorizado. Cliente no encontrado.',
      });
    }

    if ((payload.ver ?? 0) !== (customer.credentialVersion ?? 0)) {
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED_OR_REVOKED',
        message: 'La sesión ya no es válida.',
      });
    }

    if (!customer.isActive) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_DISABLED',
        message:
          'Acceso no autorizado. La cuenta se encuentra inactiva o deshabilitada.',
      });
    }

    return {
      id: customer.id,
      customerId: customer.id,
      email: customer.email,
      fullName: customer.fullName,
      phone: customer.phone,
      dui: customer.dui,
      createdAt: customer.createdAt,
      type: 'CUSTOMER',
    };
  }
}
