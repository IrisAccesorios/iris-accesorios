import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { OrderStatusAuthGuard } from './order-status-auth.guard';

describe('OrderStatusAuthGuard', () => {
  let guard: OrderStatusAuthGuard;

  beforeEach(() => {
    guard = new OrderStatusAuthGuard();
  });

  it('debe estar definido', () => {
    expect(guard).toBeDefined();
  });

  it('debe retornar el usuario autenticado cuando está presente', () => {
    const mockUser = { id: 'user-1', roles: ['ADMIN'] };
    const result = guard.handleRequest(null, mockUser, null);
    expect(result).toEqual(mockUser);
  });

  it('debe lanzar UnauthorizedException si no hay usuario presente', () => {
    expect(() => guard.handleRequest(null, null, null)).toThrow(
      UnauthorizedException,
    );
  });

  it('debe lanzar UnauthorizedException con código TOKEN_EXPIRED si el token expiró', () => {
    try {
      guard.handleRequest(null, null, { name: 'TokenExpiredError' });
      fail('Debería haber lanzado UnauthorizedException');
    } catch (error: any) {
      expect(error).toBeInstanceOf(UnauthorizedException);
      const response = error.getResponse();
      expect(response.code).toBe('TOKEN_EXPIRED');
    }
  });

  it('debe propagar el error si se recibe un error explícito', () => {
    const customErr = new Error('Passport internal failure');
    expect(() => guard.handleRequest(customErr, null, null)).toThrow(customErr);
  });
});
