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
      usernameField: 'email',
    });
  }

  async validate(email: string, password: string, req?: any): Promise<any> {
    if (typeof this.authService.checkLoginRateLimit === 'function' && email) {
      const normalizedEmail = (email || '').trim().toLowerCase();
      const ip = req?.ip || req?.headers?.['x-forwarded-for'] || 'local';
      this.authService.checkLoginRateLimit(`${ip}:${normalizedEmail}`);
    }

    const user = await this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.roles', 'roles')
      .addSelect('user.password_hash')
      .where('user.email = :email', { email })
      .getOne();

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
