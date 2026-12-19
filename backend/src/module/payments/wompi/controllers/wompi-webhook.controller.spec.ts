import {
  BadRequestException,
  Body,
  Controller,
  HttpStatus,
  INestApplication,
  Post,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import * as crypto from 'crypto';
import request from 'supertest';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentWebhookEventRepository } from '../../repositories/payment-webhook-event.repository';
import { WompiConfigService } from '../config/wompi-config.service';
import { WompiEnvironment } from '../config/wompi-env.validators';
import { WompiWebhookSignatureService } from '../webhook/wompi-webhook-signature.service';
import { WompiWebhookController } from './wompi-webhook.controller';

class DummyDto {
  @IsString()
  name!: string;
}

@Controller('regression-check')
class DummyRegressionController {
  @Post('echo')
  echo(@Body() dto: DummyDto) {
    return { ok: true, name: dto.name };
  }
}

describe('WompiWebhookController (BE-WOMPI-21)', () => {
  let app: INestApplication;
  const webhookSecret = 'test-webhook-secret';
  const mockWebhookRepo = {
    recordInboundEvent: jest.fn(),
  };
  const mockConfig = {
    get: jest.fn((key: string) => {
      if (key === 'WOMPI_WEBHOOK_MAX_BODY_BYTES') return 1024;
      return undefined;
    }),
  };
  const mockWompiConfig = {
    getWebhookVerificationSecret: jest.fn().mockReturnValue(webhookSecret),
    getEnvironment: jest.fn().mockReturnValue(WompiEnvironment.TEST),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockWebhookRepo.recordInboundEvent.mockResolvedValue({
      status: 'CREATED',
      event: { id: 'evt-uuid-1' },
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [WompiWebhookController, DummyRegressionController],
      providers: [
        WompiWebhookSignatureService,
        { provide: WompiConfigService, useValue: mockWompiConfig },
        { provide: PaymentWebhookEventRepository, useValue: mockWebhookRepo },
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({
      rawBody: true,
    });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        errorHttpStatusCode: HttpStatus.BAD_REQUEST,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('recibe webhook servidor-a-servidor sin JWT ni CORS, conserva rawBody exacto y persiste antes de 200', async () => {
    const rawJson =
      '{"IdTransaccion":"TX-WMP-1","ResultadoTransaccion":"ExitosaAprobada","Monto":44.00,"EnlacePago":{"Id":9001,"IdentificadorEnlaceComercio":"IRIS-ORD1-ABCD"}}';
    const sig = crypto
      .createHmac('sha256', 'test-webhook-secret')
      .update(rawJson)
      .digest('hex');

    const res = await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'application/json')
      .set('Wompi_Hash', sig)
      .send(rawJson)
      .expect(200);

    expect(res.body).toEqual(
      expect.objectContaining({
        received: true,
        status: 'CREATED',
        eventId: 'evt-uuid-1',
      }),
    );

    expect(mockWebhookRepo.recordInboundEvent).toHaveBeenCalledTimes(1);
    const callArg = mockWebhookRepo.recordInboundEvent.mock.calls[0][0];
    expect(callArg.provider).toBe(PaymentProvider.WOMPI);
    expect(Buffer.isBuffer(callArg.rawBody)).toBe(true);
    expect(callArg.rawBody.toString('utf8')).toBe(rawJson);
  });

  it('no rompe el parseo JSON ni ValidationPipe del resto de controladores con rawBody habilitado', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/regression-check/echo')
      .send({ name: 'Iris' })
      .expect(201)
      .expect({ ok: true, name: 'Iris' });

    await request(app.getHttpServer())
      .post('/api/v1/regression-check/echo')
      .send({ name: 'Iris', extraUnknown: true })
      .expect(400);
  });

  it('rechaza inmediatamente con 401 si falta wompi_hash sin persistir en BD', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'application/json')
      .send({ IdTransaccion: 'TX-NO-HASH' })
      .expect(401);

    expect(mockWebhookRepo.recordInboundEvent).not.toHaveBeenCalled();
  });

  it('rechaza con 415 Content-Type distinto de application/json y con 413 si excede límite de tamaño', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'text/plain')
      .set('wompi_hash', 'abc')
      .send('plain-text')
      .expect(415);

    const oversized = JSON.stringify({
      IdTransaccion: 'TX-BIG',
      padding: 'x'.repeat(1200),
    });

    await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'application/json')
      .set('wompi_hash', 'abc')
      .send(oversized)
      .expect(413);

    expect(mockWebhookRepo.recordInboundEvent).not.toHaveBeenCalled();
  });

  it('responde 500 cuando falla la persistencia durable en BD para que Wompi reintente', async () => {
    mockWebhookRepo.recordInboundEvent.mockRejectedValueOnce(
      new Error('DB connection lost'),
    );

    const payload = JSON.stringify({
      IdTransaccion: 'TX-DB-FAIL',
      EnlacePago: { Id: 9001 },
    });
    const sig = crypto
      .createHmac('sha256', webhookSecret)
      .update(payload)
      .digest('hex');

    await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'application/json')
      .set('wompi_hash', sig)
      .send(payload)
      .expect(500);
  });

  it('rechaza con 400 un evento autenticado sin identificadores necesarios (IdTransaccion / EnlacePago) sin persistir', async () => {
    const payload = JSON.stringify({ Monto: 44.0 });
    const sig = crypto
      .createHmac('sha256', webhookSecret)
      .update(payload)
      .digest('hex');

    await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'application/json')
      .set('wompi_hash', sig)
      .send(payload)
      .expect(400);

    expect(mockWebhookRepo.recordInboundEvent).not.toHaveBeenCalled();
  });

  it('responde 200 idempotentemente ante un reenvío DUPLICATE ya registrado', async () => {
    mockWebhookRepo.recordInboundEvent.mockResolvedValueOnce({
      status: 'DUPLICATE',
      event: { id: 'evt-existing-1' },
    });

    const payload = JSON.stringify({
      IdTransaccion: 'TX-DUP-1',
      EnlacePago: { Id: 9001 },
    });
    const sig = crypto
      .createHmac('sha256', webhookSecret)
      .update(payload)
      .digest('hex');

    const res = await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'application/json')
      .set('wompi_hash', sig)
      .send(payload)
      .expect(200);

    expect(res.body.status).toBe('DUPLICATE');
    expect(res.body.eventId).toBe('evt-existing-1');
  });

  it('rechaza con 401 y no persiste si la firma wompi_hash es inválida o el body fue alterado', async () => {
    const original = JSON.stringify({ IdTransaccion: 'TX-ORIG', Monto: 44.0 });
    const sig = crypto
      .createHmac('sha256', webhookSecret)
      .update(original)
      .digest('hex');

    const altered = JSON.stringify({ IdTransaccion: 'TX-ORIG', Monto: 1.0 });

    await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'application/json')
      .set('wompi_hash', sig)
      .send(altered)
      .expect(401);

    expect(mockWebhookRepo.recordInboundEvent).not.toHaveBeenCalled();
  });
});
