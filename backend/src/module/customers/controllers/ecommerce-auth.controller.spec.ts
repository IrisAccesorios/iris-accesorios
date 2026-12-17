import { Test, TestingModule } from '@nestjs/testing';
import { EcommerceAuthController } from './ecommerce-auth.controller';
import { CustomersService } from '../customers.service';
import { CustomerPasswordResetService } from '../password-reset/customer-password-reset.service';
import { REFRESH_TOKEN_COOKIE_NAME } from '../constants/ecommerce-auth.constant';
import type { CurrentCustomerPayload } from '../decorators/current-customer.decorator';

describe('EcommerceAuthController - Logout & Identity', () => {
  let controller: EcommerceAuthController;
  let service: any;
  let resetService: any;

  beforeEach(async () => {
    resetService = {
      forgotPassword: jest.fn(),
      verifyResetCode: jest.fn(),
      resetPassword: jest.fn(),
    };
    service = {
      register: jest.fn(),
      validateCredentials: jest.fn(),
      generateAccessToken: jest.fn(),
      issueRefreshToken: jest.fn(),
      rotateRefreshToken: jest.fn(),
      revokeSession: jest.fn().mockResolvedValue(undefined),
      setRefreshTokenCookie: jest.fn(),
      clearRefreshTokenCookie: jest.fn(),
      getMyProfile: jest.fn().mockResolvedValue({
        id: 'd3b07384-d113-49cd-a5d6-8c4d5865dec1',
        name: 'Carlos Eduardo Gómez',
        email: 'carlos.gomez@correo.com',
      }),
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EcommerceAuthController],
      providers: [
        { provide: CustomerPasswordResetService, useValue: resetService },
        {
          provide: CustomersService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<EcommerceAuthController>(EcommerceAuthController);
  });

  describe('POST /ecommerce/auth/logout', () => {
    it('debe revocar la sesión y limpiar la cookie cuando viene en req.cookies', async () => {
      const mockReq = {
        cookies: {
          [REFRESH_TOKEN_COOKIE_NAME]: 'valid_refresh_cookie_value',
        },
      } as any;
      const mockRes = {} as any;

      const result = await controller.logout(mockReq, mockRes);

      expect(service.revokeSession).toHaveBeenCalledWith(
        'valid_refresh_cookie_value',
      );
      expect(service.clearRefreshTokenCookie).toHaveBeenCalledWith(mockRes);
      expect(result).toEqual({
        success: true,
        message: 'Sesión cerrada correctamente.',
      });
    });

    it('debe admitir refreshToken enviado en el body como alternativa y limpiar la cookie', async () => {
      const mockReq = {
        cookies: {},
        body: {
          refreshToken: 'body_refresh_token_value',
        },
      } as any;
      const mockRes = {} as any;

      const result = await controller.logout(mockReq, mockRes);

      expect(service.revokeSession).toHaveBeenCalledWith(
        'body_refresh_token_value',
      );
      expect(service.clearRefreshTokenCookie).toHaveBeenCalledWith(mockRes);
      expect(result.success).toBe(true);
    });

    it('debe ser idempotente y no fallar si no viene cookie ni body (ya estaba deslogueado)', async () => {
      const mockReq = {
        cookies: {},
        body: {},
      } as any;
      const mockRes = {} as any;

      const result = await controller.logout(mockReq, mockRes);

      expect(service.revokeSession).not.toHaveBeenCalled();
      expect(service.clearRefreshTokenCookie).toHaveBeenCalledWith(mockRes);
      expect(result).toEqual({
        success: true,
        message: 'Sesión cerrada correctamente.',
      });
    });
  });

  describe('GET /ecommerce/auth/me', () => {
    it('debe delegar a getMyProfile con el cliente autenticado', async () => {
      const mockCustomer: CurrentCustomerPayload = {
        id: 'cust-123',
        customerId: 'cust-123',
        email: 'test@correo.com',
        fullName: 'Cliente Prueba',
        type: 'CUSTOMER',
      };

      const result = await controller.me(mockCustomer);

      expect(service.getMyProfile).toHaveBeenCalledWith(
        mockCustomer.id,
        mockCustomer,
      );
      expect(result.success).toBe(true);
      expect(result.data.name).toBe('Carlos Eduardo Gómez');
    });
  });

  describe('POST /ecommerce/auth/refresh', () => {
    it('debe renovar el access token y actualizar la cookie con éxito', async () => {
      const mockReq = {
        cookies: {
          [REFRESH_TOKEN_COOKIE_NAME]: 'valid_refresh_cookie_value',
        },
      } as any;
      const mockRes = {} as any;

      service.rotateRefreshToken.mockResolvedValue({
        rawToken: 'new_rotated_raw_token',
        cookieMaxAge: 86400,
        customerId: 'cust-123',
      });
      service.findOne.mockResolvedValue({
        id: 'cust-123',
        email: 'carlos@correo.com',
        fullName: 'Carlos Gómez',
        isActive: true,
      });
      service.generateAccessToken.mockResolvedValue('fresh_new_access_token');

      const result = await controller.refresh(mockReq, mockRes);

      expect(service.rotateRefreshToken).toHaveBeenCalledWith(
        'valid_refresh_cookie_value',
      );
      expect(service.findOne).toHaveBeenCalledWith('cust-123');
      expect(service.generateAccessToken).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'cust-123', isActive: true }),
      );
      expect(service.setRefreshTokenCookie).toHaveBeenCalledWith(
        mockRes,
        'new_rotated_raw_token',
        86400,
      );

      // Respuesta estándar y sin exposición de datos privados
      expect(result).toEqual({
        success: true,
        data: {
          accessToken: 'fresh_new_access_token',
          expiresIn: 900,
        },
      });
      expect(result.data).not.toHaveProperty('password');
      expect(result.data).not.toHaveProperty('addresses');
      expect(result.data).not.toHaveProperty('email');
    });

    it('debe admitir refreshToken enviado en el body como fallback', async () => {
      const mockReq = {
        cookies: {},
        body: {
          refreshToken: 'body_refresh_token_value',
        },
      } as any;
      const mockRes = {} as any;

      service.rotateRefreshToken.mockResolvedValue({
        rawToken: 'new_token',
        cookieMaxAge: 86400,
        customerId: 'cust-123',
      });
      service.findOne.mockResolvedValue({
        id: 'cust-123',
        isActive: true,
      });
      service.generateAccessToken.mockResolvedValue(
        'access_token_body_fallback',
      );

      const result = await controller.refresh(mockReq, mockRes, mockReq.body);

      expect(service.rotateRefreshToken).toHaveBeenCalledWith(
        'body_refresh_token_value',
      );
      expect(result.data.accessToken).toBe('access_token_body_fallback');
    });

    it('debe limpiar la cookie y lanzar 401 SESSION_EXPIRED_OR_REVOKED si no se provee refresh token', async () => {
      const mockReq = { cookies: {} } as any;
      const mockRes = {} as any;

      try {
        await controller.refresh(mockReq, mockRes);
        fail('Se esperaba que lanzara UnauthorizedException');
      } catch (error: any) {
        expect(service.clearRefreshTokenCookie).toHaveBeenCalledWith(mockRes);
        expect(error.getStatus()).toBe(401);
        expect(error.getResponse().code).toBe('SESSION_EXPIRED_OR_REVOKED');
      }
    });

    it('debe limpiar la cookie y re-lanzar 401 si rotateRefreshToken falla (sesión vencida o revocada)', async () => {
      const mockReq = {
        cookies: {
          [REFRESH_TOKEN_COOKIE_NAME]: 'expired_or_revoked_token',
        },
      } as any;
      const mockRes = {} as any;

      const sessionExpiredError =
        new (require('@nestjs/common').UnauthorizedException)({
          code: 'SESSION_EXPIRED_OR_REVOKED',
          message: 'La sesión ha expirado o ya no es válida',
        });
      service.rotateRefreshToken.mockRejectedValue(sessionExpiredError);

      try {
        await controller.refresh(mockReq, mockRes);
        fail('Se esperaba que lanzara UnauthorizedException');
      } catch (error: any) {
        expect(service.clearRefreshTokenCookie).toHaveBeenCalledWith(mockRes);
        expect(error.getStatus()).toBe(401);
        expect(error.getResponse().code).toBe('SESSION_EXPIRED_OR_REVOKED');
      }
    });

    it('debe limpiar la cookie y lanzar 401 ACCOUNT_DISABLED si el cliente asociado está inactivo', async () => {
      const mockReq = {
        cookies: {
          [REFRESH_TOKEN_COOKIE_NAME]: 'valid_token_but_disabled_account',
        },
      } as any;
      const mockRes = {} as any;

      service.rotateRefreshToken.mockResolvedValue({
        rawToken: 'new_token',
        cookieMaxAge: 86400,
        customerId: 'disabled-cust-id',
      });
      service.findOne.mockResolvedValue({
        id: 'disabled-cust-id',
        isActive: false,
      });

      try {
        await controller.refresh(mockReq, mockRes);
        fail('Se esperaba que lanzara UnauthorizedException');
      } catch (error: any) {
        expect(service.clearRefreshTokenCookie).toHaveBeenCalledWith(mockRes);
        expect(error.getStatus()).toBe(401);
        expect(error.getResponse().code).toBe('ACCOUNT_DISABLED');
      }
    });
  });

  describe('BE-FIX/ALL-02: EcommerceAuthController - Login & Register rememberMe', () => {
    const mockCustomer = {
      id: 'cust-uuid-1',
      fullName: 'Juan Perez',
      email: 'juan@example.com',
      phone: '+50371234567',
      dui: '01234567-8',
      credentialVersion: 1,
    };

    it('login con rememberMe = true debe emitir cookie persistente con maxAge de 24 horas (86400)', async () => {
      service.validateCredentials.mockResolvedValue(mockCustomer);
      service.generateAccessToken.mockResolvedValue('jwt_access_token');
      service.issueRefreshToken.mockResolvedValue({
        rawToken: 'refresh_token_long',
        cookieMaxAge: 86400,
      });

      const mockReq = { ip: '127.0.0.1' } as any;
      const mockRes = {} as any;

      const result = await controller.login(
        {
          email: 'juan@example.com',
          password: 'Password123!',
          rememberMe: true,
        },
        mockReq,
        'Mozilla/5.0',
        mockRes,
      );

      expect(service.issueRefreshToken).toHaveBeenCalledWith(
        mockCustomer.id,
        true,
        'Mozilla/5.0',
        expect.any(String),
        1,
      );
      expect(service.setRefreshTokenCookie).toHaveBeenCalledWith(
        mockRes,
        'refresh_token_long',
        86400,
      );
      expect(result.success).toBe(true);
      expect(result.data.customer.id).toBe(mockCustomer.id);
      expect(result.data.customer).not.toHaveProperty('rememberMe');
    });

    it('login con rememberMe = false debe emitir cookie de sesión con cookieMaxAge undefined', async () => {
      service.validateCredentials.mockResolvedValue(mockCustomer);
      service.generateAccessToken.mockResolvedValue('jwt_access_token');
      service.issueRefreshToken.mockResolvedValue({
        rawToken: 'refresh_token_session',
        cookieMaxAge: undefined,
      });

      const mockReq = { ip: '127.0.0.1' } as any;
      const mockRes = {} as any;

      const result = await controller.login(
        {
          email: 'juan@example.com',
          password: 'Password123!',
          rememberMe: false,
        },
        mockReq,
        'Mozilla/5.0',
        mockRes,
      );

      expect(service.issueRefreshToken).toHaveBeenCalledWith(
        mockCustomer.id,
        false,
        'Mozilla/5.0',
        expect.any(String),
        1,
      );
      expect(service.setRefreshTokenCookie).toHaveBeenCalledWith(
        mockRes,
        'refresh_token_session',
        undefined,
      );
      expect(result.success).toBe(true);
      expect(result.data.customer).not.toHaveProperty('rememberMe');
    });

    it('si issueRefreshToken falla por error transaccional, no debe emitir cookie usable', async () => {
      service.validateCredentials.mockResolvedValue(mockCustomer);
      service.generateAccessToken.mockResolvedValue('jwt_access_token');
      service.issueRefreshToken.mockRejectedValue(new Error('TX_FAILED'));

      const mockReq = { ip: '127.0.0.1' } as any;
      const mockRes = {} as any;

      await expect(
        controller.login(
          {
            email: 'juan@example.com',
            password: 'Password123!',
            rememberMe: true,
          },
          mockReq,
          'Mozilla/5.0',
          mockRes,
        ),
      ).rejects.toThrow('TX_FAILED');

      expect(service.setRefreshTokenCookie).not.toHaveBeenCalled();
    });

    it('register debe emitir cookie de sesión con rememberMe = false por defecto (cookieMaxAge undefined)', async () => {
      service.register.mockResolvedValue({
        customer: mockCustomer,
        accessToken: 'access_jwt',
        rawRefreshToken: 'refresh_jwt',
        cookieMaxAge: undefined,
      });

      const mockReq = { ip: '127.0.0.1' } as any;
      const mockRes = {} as any;

      const result = await controller.register(
        {
          fullName: 'Juan Perez',
          email: 'juan@example.com',
          password: 'Password123!',
          phone: '+50371234567',
          departmentId: '06',
          districtId: '0614',
          addressLine1: 'Calle 1',
          legalAcceptances: [],
        } as any,
        mockReq,
        'Mozilla/5.0',
        mockRes,
      );

      expect(service.setRefreshTokenCookie).toHaveBeenCalledWith(
        mockRes,
        'refresh_jwt',
        undefined,
      );
      expect(result.success).toBe(true);
      expect(result.data.customer).not.toHaveProperty('rememberMe');
    });
  });

  describe('BE-FIX/ALL-03: EcommerceAuthController - Refresh respetando rememberMe y credentialVersion', () => {
    it('refresh para sesión rememberMe = false debe emitir cookie de sesión con cookieMaxAge undefined', async () => {
      const mockReq = {
        cookies: { [REFRESH_TOKEN_COOKIE_NAME]: 'token_session' },
      } as any;
      const mockRes = {} as any;

      service.rotateRefreshToken.mockResolvedValue({
        rawToken: 'new_token_session',
        cookieMaxAge: undefined,
        customerId: 'cust-uuid-1',
        credentialVersion: 0,
      });
      service.findOne.mockResolvedValue({
        id: 'cust-uuid-1',
        isActive: true,
        credentialVersion: 0,
      });
      service.generateAccessToken.mockResolvedValue('jwt_access');

      const result = await controller.refresh(mockReq, mockRes);

      expect(service.rotateRefreshToken).toHaveBeenCalledWith('token_session');
      expect(service.setRefreshTokenCookie).toHaveBeenCalledWith(
        mockRes,
        'new_token_session',
        undefined,
      );
      expect(result.success).toBe(true);
    });

    it('refresh para sesión rememberMe = true debe emitir cookie con maxAge decreciente de remainingSeconds', async () => {
      const mockReq = {
        cookies: { [REFRESH_TOKEN_COOKIE_NAME]: 'token_remember' },
      } as any;
      const mockRes = {} as any;

      service.rotateRefreshToken.mockResolvedValue({
        rawToken: 'new_token_remember',
        cookieMaxAge: 43200, // 12h restantes
        customerId: 'cust-uuid-1',
        credentialVersion: 0,
      });
      service.findOne.mockResolvedValue({
        id: 'cust-uuid-1',
        isActive: true,
        credentialVersion: 0,
      });
      service.generateAccessToken.mockResolvedValue('jwt_access');

      const result = await controller.refresh(mockReq, mockRes);

      expect(service.rotateRefreshToken).toHaveBeenCalledWith('token_remember');
      expect(service.setRefreshTokenCookie).toHaveBeenCalledWith(
        mockRes,
        'new_token_remember',
        43200,
      );
      expect(result.success).toBe(true);
    });

    it('refresh con mismatch de credentialVersion debe limpiar la cookie y lanzar ACCOUNT_DISABLED', async () => {
      const mockReq = {
        cookies: { [REFRESH_TOKEN_COOKIE_NAME]: 'token_old_version' },
      } as any;
      const mockRes = {} as any;

      service.rotateRefreshToken.mockResolvedValue({
        rawToken: 'new_token',
        cookieMaxAge: 86400,
        customerId: 'cust-uuid-1',
        credentialVersion: 1, // La sesión fue creada con versión 1
      });
      service.findOne.mockResolvedValue({
        id: 'cust-uuid-1',
        isActive: true,
        credentialVersion: 2, // La versión del cliente cambió a 2 (e.g. reseteo de contraseña)
      });

      await expect(controller.refresh(mockReq, mockRes)).rejects.toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ code: 'ACCOUNT_DISABLED' }),
        }),
      );
      expect(service.clearRefreshTokenCookie).toHaveBeenCalledWith(mockRes);
    });
  });

  describe('BE-IN/MAIL-01: EcommerceAuthController - Password Reset Headers & Delegation', () => {
    const createHeadersRes = () => {
      const headers: Record<string, string> = {};
      return {
        headers,
        setHeader: jest.fn((key: string, value: string) => {
          headers[key] = value;
        }),
      };
    };

    it('forgotPassword aplica Cache-Control: no-store, Pragma, X-Content-Type-Options y Retry-After en 429', async () => {
      const resOk = createHeadersRes();
      resetService.forgotPassword.mockResolvedValueOnce({
        message: 'Respuesta neutra',
      });

      const out = await controller.forgotPassword(
        { email: 'buyer@example.com' },
        { ip: '10.0.0.1' } as any,
        resOk as any,
      );

      expect(out).toEqual({
        success: true,
        data: { message: 'Respuesta neutra' },
      });
      expect(resOk.headers['Cache-Control']).toBe(
        'no-store, no-cache, max-age=0, private',
      );
      expect(resOk.headers.Pragma).toBe('no-cache');
      expect(resOk.headers['X-Content-Type-Options']).toBe('nosniff');

      const res429 = createHeadersRes();
      resetService.forgotPassword.mockRejectedValueOnce({
        getStatus: () => 429,
      });

      await expect(
        controller.forgotPassword(
          { email: 'buyer@example.com' },
          { ip: '10.0.0.1' } as any,
          res429 as any,
        ),
      ).rejects.toBeDefined();
      expect(res429.headers['Retry-After']).toBe('600');
    });

    it('verifyResetCode y resetPassword aplican headers no-store y resetPassword limpia cookie de sesión del comprador', async () => {
      const resVerify = createHeadersRes();
      resetService.verifyResetCode.mockResolvedValueOnce({
        resetAuthorization: 'opaque-grant-token',
        expiresIn: 600,
      });

      const verified = await controller.verifyResetCode(
        { email: 'buyer@example.com', code: '004219' },
        { ip: '10.0.0.1' } as any,
        resVerify as any,
      );
      expect(verified).toEqual({
        success: true,
        data: { resetAuthorization: 'opaque-grant-token', expiresIn: 600 },
      });
      expect(resVerify.headers['Cache-Control']).toContain('no-store');

      const resReset = createHeadersRes();
      resetService.resetPassword.mockResolvedValueOnce({
        message: 'Contraseña actualizada. Inicia sesión nuevamente.',
      });

      const resetOut = await controller.resetPassword(
        {
          resetAuthorization: 'opaque-grant-token',
          newPassword: 'NewStrongPassword1!',
          confirmPassword: 'NewStrongPassword1!',
        },
        { ip: '10.0.0.1' } as any,
        resReset as any,
      );

      expect(resetOut).toEqual({
        success: true,
        data: { message: 'Contraseña actualizada. Inicia sesión nuevamente.' },
      });
      expect(service.clearRefreshTokenCookie).toHaveBeenCalledWith(resReset);
      expect(resReset.headers['Cache-Control']).toContain('no-store');
    });
  });
});
