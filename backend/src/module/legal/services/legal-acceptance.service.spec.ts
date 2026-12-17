import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LegalAcceptanceService } from './legal-acceptance.service';
import { ContentLegalDocument } from '../../content-manager/entities/content-legal-document.entity';
import { CustomerLegalAcceptance } from '../entities/customer-legal-acceptance.entity';
import { OrderLegalAcceptance } from '../entities/order-legal-acceptance.entity';
import {
  LegalDocumentStatus,
  LegalDocumentType,
} from '../../content-manager/enums/legal-document.enum';
import { LegalDocType } from '../dto/legal-acceptance.dto';
import {
  LegalAcceptanceRequiredException,
  LegalDocumentNotPublishedException,
  LegalDocumentVersionChangedException,
  LegalReacceptanceRequiredException,
} from '../exceptions/legal-domain.exceptions';

describe('LegalAcceptanceService (*.spec.ts)', () => {
  let service: LegalAcceptanceService;
  let legalDocRepo: jest.Mocked<Partial<Repository<ContentLegalDocument>>>;
  let customerAcceptanceRepo: jest.Mocked<
    Partial<Repository<CustomerLegalAcceptance>>
  >;
  let orderAcceptanceRepo: jest.Mocked<
    Partial<Repository<OrderLegalAcceptance>>
  >;

  const mockTermsDoc = {
    id: 'terms-uuid',
    type: LegalDocumentType.TERMS,
    status: LegalDocumentStatus.PUBLISHED,
    publishedAt: new Date('2026-10-01T10:00:00Z'),
    draftContent: {
      title: 'Términos y Condiciones Borrador',
      sections: [{ heading: '1. Términos', blocks: [] }],
    },
    publishedContent: {
      versionId: 'terms-v1-uuid',
      title: 'Términos y Condiciones',
      sections: [{ heading: '1. Términos', blocks: [] }],
    },
    lastUpdatedAt: new Date('2026-10-01T10:00:00Z'),
    createdAt: new Date('2026-10-01T10:00:00Z'),
  } as unknown as ContentLegalDocument;

  const mockPrivacyDoc = {
    id: 'privacy-uuid',
    type: LegalDocumentType.PRIVACY,
    status: LegalDocumentStatus.PUBLISHED,
    publishedAt: new Date('2026-10-01T10:00:00Z'),
    draftContent: {
      title: 'Política de Privacidad Borrador',
      sections: [{ heading: '1. Privacidad', blocks: [] }],
    },
    publishedContent: {
      versionId: 'privacy-v1-uuid',
      title: 'Política de Privacidad',
      sections: [{ heading: '1. Privacidad', blocks: [] }],
    },
    lastUpdatedAt: new Date('2026-10-01T10:00:00Z'),
    createdAt: new Date('2026-10-01T10:00:00Z'),
  } as unknown as ContentLegalDocument;

  beforeEach(async () => {
    legalDocRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
    };
    customerAcceptanceRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };
    orderAcceptanceRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LegalAcceptanceService,
        {
          provide: getRepositoryToken(ContentLegalDocument),
          useValue: legalDocRepo,
        },
        {
          provide: getRepositoryToken(CustomerLegalAcceptance),
          useValue: customerAcceptanceRepo,
        },
        {
          provide: getRepositoryToken(OrderLegalAcceptance),
          useValue: orderAcceptanceRepo,
        },
      ],
    }).compile();

    service = module.get<LegalAcceptanceService>(LegalAcceptanceService);
  });

  describe('getCurrentVersions', () => {
    it('debe retornar las versiones vigentes cuando ambos documentos están publicados', async () => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([
        mockTermsDoc,
        mockPrivacyDoc,
      ]);

      const result = await service.getCurrentVersions();

      expect(result.TERMS.versionId).toBe('terms-v1-uuid');
      expect(result.PRIVACY.versionId).toBe('privacy-v1-uuid');
    });

    it('debe lanzar LegalDocumentNotPublishedException (503) si TERMS no está publicado', async () => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([mockPrivacyDoc]);

      await expect(service.getCurrentVersions()).rejects.toThrow(
        LegalDocumentNotPublishedException,
      );
    });

    it('debe lanzar LegalDocumentNotPublishedException (503) si PRIVACY no está publicado', async () => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([mockTermsDoc]);

      await expect(service.getCurrentVersions()).rejects.toThrow(
        LegalDocumentNotPublishedException,
      );
    });
  });

  describe('validateAcceptances', () => {
    beforeEach(() => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([
        mockTermsDoc,
        mockPrivacyDoc,
      ]);
    });

    it('debe lanzar 400 si el arreglo de aceptaciones está vacío o es nulo', async () => {
      await expect(service.validateAcceptances([])).rejects.toThrow(
        LegalAcceptanceRequiredException,
      );
      await expect(service.validateAcceptances(undefined)).rejects.toThrow(
        LegalAcceptanceRequiredException,
      );
    });

    it('debe lanzar 400 si falta TERMS o PRIVACY en las aceptaciones', async () => {
      await expect(
        service.validateAcceptances([
          {
            type: LegalDocType.TERMS,
            versionId: 'terms-v1-uuid',
            accepted: true,
          },
        ]),
      ).rejects.toThrow(LegalAcceptanceRequiredException);
    });

    it('debe lanzar 400 si accepted no es true para alguno de los documentos', async () => {
      await expect(
        service.validateAcceptances([
          {
            type: LegalDocType.TERMS,
            versionId: 'terms-v1-uuid',
            accepted: false,
          },
          {
            type: LegalDocType.PRIVACY,
            versionId: 'privacy-v1-uuid',
            accepted: true,
          },
        ]),
      ).rejects.toThrow(LegalAcceptanceRequiredException);
    });

    it('debe lanzar 409 si el versionId enviado no coincide con la versión vigente', async () => {
      await expect(
        service.validateAcceptances([
          {
            type: LegalDocType.TERMS,
            versionId: 'terms-outdated-uuid',
            accepted: true,
          },
          {
            type: LegalDocType.PRIVACY,
            versionId: 'privacy-v1-uuid',
            accepted: true,
          },
        ]),
      ).rejects.toThrow(LegalDocumentVersionChangedException);
    });

    it('debe tener éxito cuando ambas versiones coinciden y accepted es true', async () => {
      const result = await service.validateAcceptances([
        {
          type: LegalDocType.TERMS,
          versionId: 'terms-v1-uuid',
          accepted: true,
        },
        {
          type: LegalDocType.PRIVACY,
          versionId: 'privacy-v1-uuid',
          accepted: true,
        },
      ]);

      expect(result.TERMS.versionId).toBe('terms-v1-uuid');
      expect(result.PRIVACY.versionId).toBe('privacy-v1-uuid');
    });
  });

  describe('checkCustomerAcceptanceStatus & assertCustomerCanCheckout', () => {
    beforeEach(() => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([
        mockTermsDoc,
        mockPrivacyDoc,
      ]);
    });

    it('debe indicar requiresAcceptance = true si el cliente no ha aceptado la versión vigente', async () => {
      (customerAcceptanceRepo.findOne as jest.Mock).mockResolvedValue(null);

      const status = await service.checkCustomerAcceptanceStatus('cust-uuid');

      expect(status.requiresAcceptance).toBe(true);
      expect(status.documents.every((d) => !d.accepted)).toBe(true);
    });

    it('debe indicar requiresAcceptance = false si el cliente aceptó las versiones vigentes', async () => {
      (customerAcceptanceRepo.findOne as jest.Mock).mockResolvedValueOnce({
        id: 'acc-1',
        documentType: LegalDocType.TERMS,
        versionId: 'terms-v1-uuid',
        acceptedAt: new Date(),
      });

      (customerAcceptanceRepo.findOne as jest.Mock).mockResolvedValueOnce({
        id: 'acc-2',
        documentType: LegalDocType.PRIVACY,
        versionId: 'privacy-v1-uuid',
        acceptedAt: new Date(),
      });

      const status = await service.checkCustomerAcceptanceStatus('cust-uuid');

      expect(status.requiresAcceptance).toBe(false);
      expect(status.documents.every((d) => d.accepted)).toBe(true);
    });

    it('assertCustomerCanCheckout debe lanzar 409 si requiresAcceptance es true', async () => {
      (customerAcceptanceRepo.findOne as jest.Mock).mockResolvedValue(null);

      await expect(
        service.assertCustomerCanCheckout('cust-uuid'),
      ).rejects.toThrow(LegalReacceptanceRequiredException);
    });

    it('assertCustomerCanCheckout debe permitir el flujo si todo está aceptado', async () => {
      (customerAcceptanceRepo.findOne as jest.Mock)
        .mockResolvedValueOnce({
          versionId: 'terms-v1-uuid',
          documentType: LegalDocType.TERMS,
        } as any)
        .mockResolvedValueOnce({
          versionId: 'privacy-v1-uuid',
          documentType: LegalDocType.PRIVACY,
        } as any);

      await expect(
        service.assertCustomerCanCheckout('cust-uuid'),
      ).resolves.toBeUndefined();
    });
  });

  describe('recordCustomerAcceptances & recordOrderAcceptances', () => {
    it('debe registrar aceptaciones de cliente idempotentemente', async () => {
      (customerAcceptanceRepo.findOne as jest.Mock).mockResolvedValue(null);

      await service.recordCustomerAcceptances(
        'cust-uuid',
        [
          {
            type: LegalDocType.TERMS,
            versionId: 'terms-v1-uuid',
            accepted: true,
          },
          {
            type: LegalDocType.PRIVACY,
            versionId: 'privacy-v1-uuid',
            accepted: true,
          },
        ],
        '192.168.1.1',
        'Mozilla/5.0',
      );

      expect(customerAcceptanceRepo.save).toHaveBeenCalledTimes(2);
    });

    it('debe registrar aceptaciones de orden idempotentemente', async () => {
      (orderAcceptanceRepo.findOne as jest.Mock).mockResolvedValue(null);

      await service.recordOrderAcceptances(
        'order-uuid',
        [
          {
            type: LegalDocType.TERMS,
            versionId: 'terms-v1-uuid',
            accepted: true,
          },
          {
            type: LegalDocType.PRIVACY,
            versionId: 'privacy-v1-uuid',
            accepted: true,
          },
        ],
        '192.168.1.1',
        'Mozilla/5.0',
      );

      expect(orderAcceptanceRepo.save).toHaveBeenCalledTimes(2);
    });
  });

  describe('ERP Evidence: getCustomerAcceptanceHistory & getOrderAcceptances', () => {
    it('debe retornar el historial de aceptaciones de un cliente con isCurrent calculado', async () => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([
        mockTermsDoc,
        mockPrivacyDoc,
      ]);
      (customerAcceptanceRepo.find as jest.Mock).mockResolvedValue([
        {
          id: 'acc-1',
          documentType: LegalDocType.TERMS,
          versionId: 'terms-v1-uuid',
          acceptedAt: new Date('2026-10-02T10:00:00Z'),
          ipAddress: '192.168.1.1',
          userAgent: 'Chrome',
        },
        {
          id: 'acc-2',
          documentType: LegalDocType.TERMS,
          versionId: 'terms-v0-uuid',
          acceptedAt: new Date('2026-09-01T10:00:00Z'),
          ipAddress: '192.168.1.1',
          userAgent: 'Chrome',
        },
      ]);

      const history = await service.getCustomerAcceptanceHistory('cust-uuid');

      expect(history).toHaveLength(2);
      expect(history[0].isCurrent).toBe(true);
      expect(history[1].isCurrent).toBe(false);
    });

    it('debe retornar aceptaciones de una orden', async () => {
      (orderAcceptanceRepo.find as jest.Mock).mockResolvedValue([
        {
          id: 'ord-acc-1',
          documentType: LegalDocType.TERMS,
          versionId: 'terms-v1-uuid',
          acceptedAt: new Date(),
        },
      ]);

      const acceptances = await service.getOrderAcceptances('order-uuid');

      expect(acceptances).toHaveLength(1);
      expect(acceptances[0].documentType).toBe(LegalDocType.TERMS);
    });

    it('debe retornar historicalContentAvailable y publishedAt para evidencias de cliente', async () => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([
        mockTermsDoc,
        mockPrivacyDoc,
      ]);
      (customerAcceptanceRepo.find as jest.Mock).mockResolvedValue([
        {
          id: 'acc-1',
          documentType: LegalDocType.TERMS,
          versionId: 'terms-v1-uuid',
          acceptedAt: new Date('2026-10-02T10:00:00Z'),
        },
        {
          id: 'acc-legacy',
          documentType: LegalDocType.PRIVACY,
          versionId: 'legacy-unrecoverable-version',
          acceptedAt: null,
        },
      ]);

      const history = await service.getCustomerAcceptanceHistory('cust-uuid');

      expect(history).toHaveLength(2);
      expect(history[0].historicalContentAvailable).toBe(true);
      expect(history[0].publishedAt).toBeInstanceOf(Date);
      expect(history[0].acceptedAt).toBeDefined();

      // Registro antiguo sin evidencia recuperable
      expect(history[1].historicalContentAvailable).toBe(false);
      expect(history[1].publishedAt).toBeNull();
      expect(history[1].acceptedAt).toBeNull();
    });

    it('getOrderLegalAcceptanceDetails debe combinar evidencia persistida y snapshot', async () => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([mockTermsDoc]);
      (orderAcceptanceRepo.find as jest.Mock).mockResolvedValue([
        {
          id: 'ord-1',
          orderId: 'order-123',
          documentType: LegalDocType.TERMS,
          versionId: 'terms-v1-uuid',
          acceptedAt: new Date('2026-11-18T20:30:00Z'),
        },
      ]);

      const details = await service.getOrderLegalAcceptanceDetails(
        'order-123',
        [
          {
            type: LegalDocType.PRIVACY,
            versionId: 'privacy-v1-uuid',
            acceptedAt: '2026-11-18T20:30:00Z',
          },
        ],
      );

      expect(details).toHaveLength(2);
      expect(details[0].documentType).toBe(LegalDocType.TERMS);
      expect(details[0].historicalContentAvailable).toBe(true);
      expect(details[0].acceptedAt).toBeDefined();

      expect(details[1].documentType).toBe(LegalDocType.PRIVACY);
    });
  });

  describe('BE-02 & BE-03: findLegalDocumentVersion', () => {
    const docWithHistory = {
      id: 'terms-uuid',
      type: LegalDocumentType.TERMS,
      status: LegalDocumentStatus.PUBLISHED,
      publishedAt: new Date('2026-11-18T18:00:00Z'),
      publishedContent: {
        versionId: 'terms-v2-uuid',
        title: 'Términos Versión 2',
        sections: [{ heading: 'V2', blocks: [] }],
        _versionHistory: [
          {
            versionId: 'terms-v1-uuid',
            documentType: LegalDocumentType.TERMS,
            title: 'Términos Versión 1',
            publishedAt: '2026-10-01T10:00:00.000Z',
            sections: [{ heading: 'V1', blocks: [] }],
          },
        ],
      },
    } as any;

    it('debe recuperar la versión publicada actual', async () => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([docWithHistory]);

      const result = await service.findLegalDocumentVersion('terms-v2-uuid');

      expect(result.documentType).toBe(LegalDocumentType.TERMS);
      expect(result.versionId).toBe('terms-v2-uuid');
      expect(result.title).toBe('Términos Versión 2');
      expect(result.sections).toHaveLength(1);
    });

    it('debe recuperar una versión histórica previa preservada en _versionHistory', async () => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([docWithHistory]);

      const result = await service.findLegalDocumentVersion('terms-v1-uuid');

      expect(result.documentType).toBe(LegalDocumentType.TERMS);
      expect(result.versionId).toBe('terms-v1-uuid');
      expect(result.title).toBe('Términos Versión 1');
      expect(result.publishedAt).toBe('2026-10-01T10:00:00.000Z');
      expect(result.sections).toHaveLength(1);
    });

    it('debe lanzar BadRequestException (400) si el formato del versionId es inválido', async () => {
      await expect(service.findLegalDocumentVersion('')).rejects.toThrow(
        'Identificador de versión legal inválido',
      );

      await expect(
        service.findLegalDocumentVersion('id with spaces and $ymb@ls!'),
      ).rejects.toThrow('Identificador de versión legal inválido');
    });

    it('debe lanzar NotFoundException (404) si la versión no existe en el historial', async () => {
      (legalDocRepo.find as jest.Mock).mockResolvedValue([docWithHistory]);

      await expect(
        service.findLegalDocumentVersion('non-existent-version-id'),
      ).rejects.toThrow(
        'La versión solicitada carece de contenido histórico recuperable',
      );
    });
  });
});
