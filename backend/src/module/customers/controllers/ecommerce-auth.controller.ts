// src/module/customers/controllers/ecommerce-auth.controller.ts
import {
  Controller,
  Post,
  Body,
  Res,
  Req,
  Headers,
  HttpCode,
  HttpStatus,
  Get,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiConflictResponse,
  ApiUnprocessableEntityResponse,
  ApiBody,
  ApiBearerAuth,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import * as crypto from 'crypto';
import { CustomersService } from '../customers.service';
import { CustomerPasswordResetService } from '../password-reset/customer-password-reset.service';
import { ForgotEcommercePasswordDto } from '../dto/forgot-ecommerce-password.dto';
import { VerifyEcommerceResetCodeDto } from '../dto/verify-ecommerce-reset-code.dto';
import { ResetEcommercePasswordDto } from '../dto/reset-ecommerce-password.dto';
import { EcommerceRegisterDto } from '../dto/ecommerce-register.dto';
import { EcommerceLoginDto } from '../dto/ecommerce-login.dto';
import { CustomerProfileResponseDto } from '../dto/customer-profile-response.dto';
import { CustomerJwtAuthGuard } from '../guards/customer-jwt-auth.guard';
import { REFRESH_TOKEN_COOKIE_NAME } from '../constants/ecommerce-auth.constant';
import { CurrentCustomer } from '../decorators/current-customer.decorator';
import { LegalAcceptanceService } from '../../legal/services/legal-acceptance.service';
import { LegalAcceptancesPayloadDto } from '../../legal/dto/legal-acceptance.dto';
import { Optional } from '@nestjs/common';
import type { CurrentCustomerPayload } from '../decorators/current-customer.decorator';

@ApiTags('Ecommerce Auth')
@Controller('ecommerce/auth')
export class EcommerceAuthController {
  constructor(
    private readonly customersService: CustomersService,
    private readonly customerPasswordReset: CustomerPasswordResetService,
    @Optional()
    private readonly legalAcceptanceService?: LegalAcceptanceService,
  ) {}

  private setResetHeaders(res: Response): void {
    res.setHeader('Cache-Control', 'no-store, no-cache, max-age=0, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }

  private async executeReset<T>(
    res: Response,
    action: () => Promise<T>,
  ): Promise<T> {
    this.setResetHeaders(res);
    try {
      return await action();
    } catch (err: any) {
      if (typeof err?.getStatus === 'function' && err.getStatus() === 429) {
        res.setHeader('Retry-After', '600');
      }
      throw err;
    }
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Solicitar OTP de recuperación exclusivamente para compradores',
  })
  @ApiBody({ type: ForgotEcommercePasswordDto })
  @ApiOkResponse({
    description: 'Respuesta neutra (no se indica si el cliente existe)',
  })
  @ApiBadRequestResponse({ description: 'Correo inválido' })
  @ApiTooManyRequestsResponse({ description: 'Cuota pública alcanzada' })
  async forgotPassword(
    @Body() dto: ForgotEcommercePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.executeReset(res, async () => ({
      success: true,
      data: await this.customerPasswordReset.forgotPassword(
        dto.email,
        req.ip || '',
      ),
    }));
  }

  @Post('verify-reset-code')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Validar OTP y emitir autorización temporal de uso único (10 minutos)',
  })
  @ApiBody({ type: VerifyEcommerceResetCodeDto })
  @ApiOkResponse({
    description: 'Incluye resetAuthorization y expiresIn=600. No es JWT.',
  })
  @ApiUnauthorizedResponse({
    description: 'Código incorrecto, usado, expirado o agotado',
  })
  @ApiTooManyRequestsResponse({ description: 'Cuota alcanzada' })
  async verifyResetCode(
    @Body() dto: VerifyEcommerceResetCodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.executeReset(res, async () => ({
      success: true,
      data: await this.customerPasswordReset.verifyResetCode(
        dto.email,
        dto.code,
        req.ip || '',
      ),
    }));
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Restablecer contraseña de comprador con autorización temporal válida',
  })
  @ApiBody({ type: ResetEcommercePasswordDto })
  @ApiOkResponse({
    description: 'Contraseña cambiada; se requiere login nuevo, sin emitir JWT',
  })
  @ApiBadRequestResponse({ description: 'Contraseña o confirmación inválida' })
  @ApiUnauthorizedResponse({
    description: 'Autorización inválida, usada o expirada',
  })
  @ApiTooManyRequestsResponse({ description: 'Cuota alcanzada' })
  async resetPassword(
    @Body() dto: ResetEcommercePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.executeReset(res, async () => {
      const outcome = await this.customerPasswordReset.resetPassword(
        dto.resetAuthorization,
        dto.newPassword,
        dto.confirmPassword,
        req.ip || '',
      );
      this.customersService.clearRefreshTokenCookie(res);
      return { success: true, data: outcome };
    });
  }

  @ApiOperation({
    summary: 'Registrar un nuevo cliente comprador y crear sesión',
    description:
      'Crea una nueva cuenta de cliente e-commerce, asigna su dirección principal y genera un Access Token en el cuerpo JSON junto a una cookie HttpOnly para el Refresh Token.',
  })
  @ApiBody({ type: EcommerceRegisterDto })
  @ApiCreatedResponse({
    description: 'Cliente registrado y sesión creada correctamente',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          properties: {
            accessToken: {
              type: 'string',
              example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
            },
            customer: {
              type: 'object',
              properties: {
                id: {
                  type: 'string',
                  example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec1',
                },
                fullName: { type: 'string', example: 'Carlos Eduardo Gómez' },
                email: { type: 'string', example: 'carlos.gomez@correo.com' },
                phone: { type: 'string', example: '+50371234567' },
                dui: { type: 'string', example: '01234567-8' },
              },
            },
            expiresIn: { type: 'number', example: 900 },
          },
        },
      },
    },
  })
  @ApiBadRequestResponse({
    description:
      'Error de validación en los datos de registro (VALIDATION_ERROR)',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: false },
        error: {
          type: 'object',
          properties: {
            code: { type: 'string', example: 'VALIDATION_ERROR' },
            message: {
              type: 'string',
              example: 'Los datos enviados no son válidos',
            },
            details: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  field: { type: 'string', example: 'email' },
                  errors: {
                    type: 'array',
                    items: { type: 'string' },
                    example: ['El formato del correo es inválido'],
                  },
                },
              },
            },
          },
        },
        timestamp: { type: 'string', example: '2026-08-26T19:53:00.000Z' },
      },
    },
  })
  @ApiConflictResponse({
    description:
      'El correo o DUI ya se encuentra registrado en una cuenta activa (EMAIL_ALREADY_EXISTS / DUI_ALREADY_EXISTS). Los correos y DUI de cuentas dadas de baja (deleted_at IS NOT NULL) pueden reutilizarse en un nuevo registro.',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: false },
        error: {
          type: 'object',
          properties: {
            code: { type: 'string', example: 'EMAIL_ALREADY_EXISTS' },
            message: {
              type: 'string',
              example:
                'El correo electrónico ya está registrado por otro cliente activo',
            },
            details: {
              type: 'object',
              example: { email: 'carlos.gomez@correo.com' },
            },
          },
        },
        timestamp: { type: 'string', example: '2026-08-26T19:53:00.000Z' },
      },
    },
  })
  @Post('register')
  async register(
    @Body() dto: EcommerceRegisterDto,
    @Req() req: Request,
    @Headers('user-agent') userAgent: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ipHash = req.ip
      ? crypto.createHash('sha256').update(req.ip).digest('hex')
      : undefined;

    const { customer, accessToken, rawRefreshToken, cookieMaxAge } =
      await this.customersService.register(
        dto,
        userAgent,
        ipHash,
        req.ip || undefined,
      );

    this.customersService.setRefreshTokenCookie(
      res,
      rawRefreshToken,
      cookieMaxAge,
    );

    return {
      success: true,
      data: {
        accessToken,
        customer: {
          id: customer.id,
          fullName: customer.fullName,
          email: customer.email,
          phone: customer.phone,
          dui: customer.dui,
        },
        expiresIn: 900,
      },
    };
  }

  @ApiOperation({
    summary: 'Iniciar sesión de cliente comprador',
    description:
      'Autentica un cliente e-commerce mediante email y contraseña, retornando el Access Token en el JSON y estableciendo el Refresh Token en cookie HttpOnly según la preferencia rememberMe (cookie persistente de 24 horas o de sesión). Ambos modos mantienen una expiración absoluta en servidor de 24 horas.',
  })
  @ApiBody({ type: EcommerceLoginDto })
  @ApiOkResponse({
    description: 'Inicio de sesión exitoso',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          properties: {
            accessToken: {
              type: 'string',
              example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
            },
            customer: {
              type: 'object',
              properties: {
                id: {
                  type: 'string',
                  example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec1',
                },
                fullName: { type: 'string', example: 'Carlos Eduardo Gómez' },
                email: { type: 'string', example: 'carlos.gomez@correo.com' },
                phone: { type: 'string', example: '+50371234567' },
                dui: { type: 'string', example: '01234567-8' },
              },
            },
            expiresIn: { type: 'number', example: 900 },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Credenciales inválidas (INVALID_CREDENTIALS)',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: false },
        error: {
          type: 'object',
          properties: {
            code: { type: 'string', example: 'INVALID_CREDENTIALS' },
            message: {
              type: 'string',
              example: 'Las credenciales proporcionadas no son válidas',
            },
          },
        },
        timestamp: { type: 'string', example: '2026-08-26T19:53:00.000Z' },
      },
    },
  })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: EcommerceLoginDto,
    @Req() req: Request,
    @Headers('user-agent') userAgent: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const customer = await this.customersService.validateCredentials(
      dto.email,
      dto.password,
    );

    const accessToken =
      await this.customersService.generateAccessToken(customer);

    const ipHash = req.ip
      ? crypto.createHash('sha256').update(req.ip).digest('hex')
      : undefined;
    const { rawToken, cookieMaxAge } =
      await this.customersService.issueRefreshToken(
        customer.id,
        dto.rememberMe,
        userAgent,
        ipHash,
        customer.credentialVersion ?? 0,
      );

    this.customersService.setRefreshTokenCookie(res, rawToken, cookieMaxAge);

    return {
      success: true,
      data: {
        accessToken,
        customer: {
          id: customer.id,
          fullName: customer.fullName,
          email: customer.email,
          phone: customer.phone,
          dui: customer.dui,
        },
        expiresIn: 900,
      },
    };
  }

  @ApiOperation({
    summary: 'Renovar access token mediante rotación de refresh token',
    description:
      'Renueva el access token (vigencia de 15 minutos / 900s) utilizando la cookie HttpOnly "refreshToken" (o body de respaldo). ' +
      'Implementa rotación obligatoria de refresh token sin extender la duración absoluta máxima de la sesión (24 horas). ' +
      'Este endpoint NO depende del access token anterior (no requiere cabecera Authorization), evitando loops de refresh. ' +
      'Si el token de renovación expiró, no existe o fue revocado, el servidor limpia automáticamente la cookie y responde 401 (SESSION_EXPIRED_OR_REVOKED).',
  })
  @ApiBody({
    required: false,
    description:
      'Cuerpo opcional para clientes que no soportan cookies HttpOnly (fallback alternativo)',
    schema: {
      type: 'object',
      properties: {
        refreshToken: {
          type: 'string',
          description: 'Refresh token opcional en texto plano',
          example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
        },
      },
    },
  })
  @ApiOkResponse({
    description:
      'Renovación exitosa. Retorna el nuevo access token y actualiza la cookie HttpOnly. No expone datos privados.',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          properties: {
            accessToken: {
              type: 'string',
              description: 'Nuevo access token JWT emitido',
              example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
            },
            expiresIn: {
              type: 'number',
              description:
                'Segundos de vigencia del token (fijo en 900s / 15 min)',
              example: 900,
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description:
      'Sesión expirada o token revocado (SESSION_EXPIRED_OR_REVOKED), o cuenta desactivada (ACCOUNT_DISABLED)',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: false },
        error: {
          type: 'object',
          properties: {
            code: { type: 'string', example: 'SESSION_EXPIRED_OR_REVOKED' },
            message: {
              type: 'string',
              example: 'La sesión ha expirado o ya no es válida',
            },
          },
        },
        timestamp: { type: 'string', example: '2026-09-07T18:00:00.000Z' },
      },
    },
  })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body?: { refreshToken?: string },
  ) {
    const currentRefreshToken =
      req.cookies?.[REFRESH_TOKEN_COOKIE_NAME] || body?.refreshToken;

    if (!currentRefreshToken) {
      this.customersService.clearRefreshTokenCookie(res);
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED_OR_REVOKED',
        message: 'La sesión ha expirado o ya no es válida',
      });
    }

    try {
      const { rawToken, cookieMaxAge, customerId, credentialVersion } =
        await this.customersService.rotateRefreshToken(currentRefreshToken);

      const customer = await this.customersService.findOne(customerId);
      if (
        !customer ||
        !customer.isActive ||
        (credentialVersion !== undefined &&
          (customer.credentialVersion ?? 0) !== credentialVersion)
      ) {
        this.customersService.clearRefreshTokenCookie(res);
        throw new UnauthorizedException({
          code: 'ACCOUNT_DISABLED',
          message:
            'La cuenta del cliente se encuentra inactiva o deshabilitada.',
        });
      }

      const accessToken =
        await this.customersService.generateAccessToken(customer);

      this.customersService.setRefreshTokenCookie(res, rawToken, cookieMaxAge);

      return {
        success: true,
        data: {
          accessToken,
          expiresIn: 900,
        },
      };
    } catch (error) {
      this.customersService.clearRefreshTokenCookie(res);
      throw error;
    }
  }

  @ApiOperation({
    summary: 'Cerrar sesión de cliente (Logout)',
    description:
      'Invalida la sesión activa en el servidor revocando el refresh token en base de datos y eliminando la cookie HttpOnly con la misma configuración de seguridad (Path, SameSite, Secure). ' +
      'Es una operación idempotente que no falla si la sesión ya fue cerrada con anterioridad.',
  })
  @ApiBody({
    required: false,
    description:
      'Cuerpo opcional para clientes sin soporte de cookies (fallback alternativo)',
    schema: {
      type: 'object',
      properties: {
        refreshToken: {
          type: 'string',
          description:
            'Refresh token opcional a revocar si no se utilizó cookie',
          example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Sesión cerrada correctamente y cookie eliminada del cliente',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Sesión cerrada correctamente.' },
      },
    },
  })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const currentRefreshToken =
      req.cookies?.[REFRESH_TOKEN_COOKIE_NAME] ||
      (req.body as Record<string, any>)?.refreshToken;

    if (currentRefreshToken && typeof currentRefreshToken === 'string') {
      await this.customersService.revokeSession(currentRefreshToken);
    }

    this.customersService.clearRefreshTokenCookie(res);

    return {
      success: true,
      message: 'Sesión cerrada correctamente.',
    };
  }

  @ApiOperation({
    summary:
      'Obtener información de identidad y perfil del cliente autenticado',
    description:
      'Retorna los datos de identidad y perfil del cliente autenticado para verificar la sesión activa en el portal E-Commerce. ' +
      'Reutiliza getMyProfile(). El campo email es de solo lectura.',
  })
  @ApiOkResponse({
    description:
      'Datos de sesión e identidad del cliente autenticado obtenidos exitosamente',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              format: 'uuid',
              example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec1',
            },
            name: { type: 'string', example: 'Carlos Eduardo Gómez' },
            fullName: { type: 'string', example: 'Carlos Eduardo Gómez' },
            email: {
              type: 'string',
              format: 'email',
              example: 'carlos.gomez@correo.com',
              description: 'Correo electrónico (solo lectura)',
            },
            phone: { type: 'string', example: '+50371234567' },
            dui: { type: 'string', nullable: true, example: '01234567-8' },
            role: { type: 'string', example: 'cliente' },
            createdAt: {
              type: 'string',
              format: 'date-time',
              example: '2026-08-01T10:00:00.000Z',
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description:
      'Token de acceso ausente, inválido o expirado (UNAUTHORIZED / TOKEN_EXPIRED), o cuenta deshabilitada (ACCOUNT_DISABLED)',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: false },
        error: {
          type: 'object',
          properties: {
            code: { type: 'string', example: 'UNAUTHORIZED' },
            message: {
              type: 'string',
              example: 'Acceso no autorizado. Token inválido o inexistente.',
            },
          },
        },
        timestamp: { type: 'string', example: '2026-09-07T18:00:00.000Z' },
      },
    },
  })
  @ApiBearerAuth()
  @UseGuards(CustomerJwtAuthGuard)
  @Get('me')
  async me(@CurrentCustomer() customer: CurrentCustomerPayload) {
    const profile = await this.customersService.getMyProfile(
      customer.id,
      customer,
    );
    return {
      success: true,
      data: profile,
    };
  }
  @ApiBearerAuth()
  @UseGuards(CustomerJwtAuthGuard)
  @Get('legal-acceptances')
  @ApiOperation({
    summary: 'Consultar estado de aceptación de documentos legales vigentes',
    description:
      'Verifica si el comprador autenticado tiene pendientes de aceptar versiones actualizadas de Términos o Privacidad.',
  })
  async getLegalAcceptances(
    @CurrentCustomer() customer: CurrentCustomerPayload,
  ) {
    if (!this.legalAcceptanceService) {
      return {
        success: true,
        data: { requiresAcceptance: false, documents: [] },
      };
    }
    const status =
      await this.legalAcceptanceService.checkCustomerAcceptanceStatus(
        customer.id,
      );
    return {
      success: true,
      data: status,
    };
  }

  @ApiBearerAuth()
  @UseGuards(CustomerJwtAuthGuard)
  @Post('legal-acceptances')
  @ApiOperation({
    summary:
      'Registrar nueva aceptación de documentos legales para comprador autenticado',
    description:
      'Registra la aceptación explícita de las versiones vigentes de Términos y/o Privacidad.',
  })
  async submitLegalAcceptances(
    @CurrentCustomer() customer: CurrentCustomerPayload,
    @Body() payload: LegalAcceptancesPayloadDto,
    @Req() req: Request,
    @Headers('user-agent') userAgent: string,
  ) {
    if (!this.legalAcceptanceService) {
      return {
        success: true,
        message: 'Aceptaciones legales procesadas.',
      };
    }
    await this.legalAcceptanceService.validateAcceptances(
      payload.legalAcceptances,
    );
    await this.legalAcceptanceService.recordCustomerAcceptances(
      customer.id,
      payload.legalAcceptances,
      req.ip,
      userAgent,
    );
    return {
      success: true,
      message: 'Aceptaciones legales registradas exitosamente.',
    };
  }
}
