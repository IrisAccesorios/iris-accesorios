import { ExecutionContext, CallHandler } from '@nestjs/common';
import { of } from 'rxjs';
import { NoCacheInterceptor } from './no-cache.interceptor';

describe('NoCacheInterceptor', () => {
  let interceptor: NoCacheInterceptor;

  beforeEach(() => {
    interceptor = new NoCacheInterceptor();
  });

  it('debe configurar cabeceras estrictas Cache-Control, Pragma, Expires y Surrogate-Control', (done) => {
    const mockHeaders: Record<string, string> = {};
    const mockResponse = {
      setHeader: jest.fn((name: string, value: string) => {
        mockHeaders[name] = value;
      }),
    };

    const mockExecutionContext = {
      switchToHttp: () => ({
        getResponse: () => mockResponse,
      }),
    } as unknown as ExecutionContext;

    const mockCallHandler: CallHandler = {
      handle: () => of({ test: 'data' }),
    };

    interceptor.intercept(mockExecutionContext, mockCallHandler).subscribe({
      next: (val) => {
        expect(val).toEqual({ test: 'data' });
        expect(mockResponse.setHeader).toHaveBeenCalledWith(
          'Cache-Control',
          'private, no-store, no-cache, must-revalidate, max-age=0',
        );
        expect(mockResponse.setHeader).toHaveBeenCalledWith(
          'Pragma',
          'no-cache',
        );
        expect(mockResponse.setHeader).toHaveBeenCalledWith('Expires', '0');
        expect(mockResponse.setHeader).toHaveBeenCalledWith(
          'Surrogate-Control',
          'no-store',
        );
        done();
      },
    });
  });
});
