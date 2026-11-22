import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import {
  ValidationPipe,
  HttpStatus,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NeonStorageService } from './module/storage/neon-storage.service';
import { createNeonUploadsMiddleware } from './module/storage/uploads.middleware';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  const port = Number(process.env.PORT) || 3000;
  const apiPrefix = configService.get<string>('API_PREFIX', 'api/v1');
  const host = 'http://localhost';

  // Cookie parser para refresco de tokens seguro
  app.use(cookieParser());

  // Prefijo global de la API
  app.setGlobalPrefix(apiPrefix);

  // Normalizar los orígenes permitidos: Origin del navegador NO incluye la barra final.
  // Conservar ambos sitios de Render aunque CORS_ORIGINS solo incluya uno de ellos.
  const rawOrigins = [
    'https://iris-accesorios-2.onrender.com',
    'https://iris-accesorios-1.onrender.com',
    ...(configService.get<string>('CORS_ORIGINS') || process.env.CORS_ORIGINS || '')
      .split(','),
  ];

  const allowedOrigins = [
    ...new Set(
      rawOrigins
        .map((origin) => origin?.trim())
        .filter((origin): origin is string => Boolean(origin) && origin !== '*')
        .map((origin) => {
          try {
            const parsed = new URL(origin);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
              return parsed.origin;
            }
          } catch {
            return null;
          }
          return null;
        })
        .filter((origin): origin is string => Boolean(origin)),
    ),
  ];

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'X-Cart-Token',
      'X-Order-Access-Token',
    ],
    exposedHeaders: ['X-Cart-Token'],
  });

  // /uploads ahora lee archivos de Neon Storage, sin depender del disco local.
  // Se registra después de CORS para permitir imágenes/PDF entre orígenes autorizados.
  app.use('/uploads', createNeonUploadsMiddleware(app.get(NeonStorageService)));

  // Validaciones globales
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      errorHttpStatusCode: HttpStatus.BAD_REQUEST,
      exceptionFactory: (errors) => {
        const formattedErrors = errors.map((error) => {
          const constraints = error.constraints
            ? Object.values(error.constraints)
            : [];
          return {
            field: error.property,
            errors: constraints,
          };
        });

        return new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Los datos enviados no son válidos',
          details: formattedErrors,
        });
      },
    }),
  );

  // Interceptores y filtros globales de respuesta estándar
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());

  // Configuración de Swagger
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Ecommerce API')
    .setDescription('Backend RESTful para el sistema de Ecommerce')
    .setVersion('v0.8.0-alpha')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);

  SwaggerModule.setup(`${apiPrefix}/docs`, app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'none',
      displayRequestDuration: true,
      filter: true,
    },
    customSiteTitle: 'Ecommerce API - Swagger',
  });

  await app.listen(port, '0.0.0.0');

  logger.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  logger.log('🚀 Ecommerce API iniciada correctamente');
  logger.log('');
  logger.log(`🌐 API Base     : ${host}:${port}/${apiPrefix}`);
  logger.log(`📚 Swagger UI  : ${host}:${port}/${apiPrefix}/docs`);
  logger.log(`⚡ Entorno      : ${process.env.NODE_ENV ?? 'development'}`);
  logger.log(`🔌 Puerto       : ${port}`);
  logger.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
}

bootstrap();
