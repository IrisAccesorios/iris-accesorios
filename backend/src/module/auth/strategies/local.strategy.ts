import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-local';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from '../../users/entities/user.entity';
import { AuthService } from '../services/auth.service';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly authService: AuthService,
  ) {
    super({
      usernameField: 'username',
    });
  }

  async validate(
    usernameOrEmail: string,
    password: string,
    req?: any,
  ): Promise<any> {
    const rawIdentifier = (usernameOrEmail || '').trim();
    const normalized = rawIdentifier.toLowerCase();

    if (
      typeof this.authService.checkLoginRateLimit === 'function' &&
      rawIdentifier
    ) {
      const ip = req?.ip || req?.headers?.['x-forwarded-for'] || 'local';
      this.authService.checkLoginRateLimit(`${ip}:${normalized}`);
    }

    const queryBuilder = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.roles', 'roles')
      .addSelect('user.password_hash');

    if (normalized.includes('@')) {
      queryBuilder.where('LOWER(user.email) = :identifier', {
        identifier: normalized,
      });
    } else {
      queryBuilder.where(
        'LOWER(user.username) = :identifier OR LOWER(user.email) = :identifier',
        { identifier: normalized },
      );
    }

    const user = await queryBuilder.getOne();

    if (user) {
      this.authService.checkLockout(user);

      const isPasswordMatching = await bcrypt.compare(
        password,
        user.passwordHash,
      );
      if (isPasswordMatching) {
        const { passwordHash: _, ...result } = user;
        return result;
      }

      await this.authService.handleFailedLogin(user, {
        ip: req?.ip || req?.headers?.['x-forwarded-for'],
        userAgent: req?.headers?.['user-agent'],
        correlationId: req?.headers?.['x-correlation-id'],
      });
    }

    throw new UnauthorizedException('Credenciales inválidas');
  }
}
