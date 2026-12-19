import { Test, TestingModule } from '@nestjs/testing';
import { EcommerceAuthController } from './controllers/ecommerce-auth.controller';
import { CustomersAdminController } from './controllers/customers-admin.controller';
import { CustomersService } from './customers.service';
import { CustomerPasswordResetService } from './password-reset/customer-password-reset.service';
import { CustomerOrdersService } from '../orders/services/customer-orders.service';
import { LegalAcceptanceService } from '../legal/services/legal-acceptance.service';
import { LegalDocType } from '../legal/dto/legal-acceptance.dto';
import {
  LegalAcceptanceRequiredException,
  LegalDocumentVersionChangedException,
} from '../legal/exceptions/legal-domain.exceptions';

describe('Ecommerce Customers Legal Integration (*.spec.ts)', () => {
  let authController: EcommerceAuthController;
  let adminController: CustomersAdminController;
  let customersService: jest.Mocked<Partial<CustomersService>>;
  let passwordResetService: jest.Mocked<Partial<CustomerPasswordResetService>>;
  let customerOrdersService: jest.Mocked<Partial<CustomerOrdersService>>;
  let legalAcceptanceService: jest.Mocked<Partial<LegalAcceptanceService>>;

  const mockCustomerPayload = {
    id: 'cust-uuid-1',
    email: 'carlos@correo.com',
    fullName: 'Carlos Gómez',
    credentialVersion: 0,
    roles: ['customer'],
  };

  beforeEach(async () => {
    customersService = {
      register: jest.fn(),
      findOne: jest.fn(),
      getMyProfile: jest.fn(),
      setRefreshTokenCookie: jest.fn(),
      clearRefreshTokenCookie: jest.fn(),
      revokeSession: jest.fn(),
    };

    passwordResetService = {
      forgotPassword: jest.fn(),
      verifyResetCode: jest.fn(),
      resetPassword: jest.fn(),
    };

    customerOrdersService = {
      findOrdersForCustomer: jest.fn(),
    };

    legalAcceptanceService = {
      checkCustomerAcceptanceStatus: jest.fn(),
      validateAcceptances: jest.fn(),
      recordCustomerAcceptances: jest.fn(),
      getCustomerAcceptanceHistory: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EcommerceAuthController, CustomersAdminController],
      providers: [
        { provide: CustomersService, useValue: customersService },
        {
          provide: CustomerPasswordResetService,
          useValue: passwordResetService,
        },
        { provide: CustomerOrdersService, useValue: customerOrdersService },
        { provide: LegalAcceptanceService, useValue: legalAcceptanceService },
      ],
    }).compile();

    authController = module.get<EcommerceAuthController>(
      EcommerceAuthController,
    );
    adminController = module.get<CustomersAdminController>(
      CustomersAdminController,
    );
  });

  describe('EcommerceAuthController - Legal Acceptances', () => {
    it('GET /legal-acceptances debe retornar el estado de aceptación del cliente', async () => {
      const mockStatus = {
        requiresAcceptance: false,
        documents: [
          {
            type: LegalDocType.TERMS,
            versionId: 'v1',
            currentVersionId: 'v1',
            accepted: true,
          },
          {
            type: LegalDocType.PRIVACY,
            versionId: 'v1',
            currentVersionId: 'v1',
            accepted: true,
          },
        ],
      };
      (
        legalAcceptanceService.checkCustomerAcceptanceStatus as jest.Mock
      ).mockResolvedValue(mockStatus);

      const res = await authController.getLegalAcceptances(
        mockCustomerPayload as any,
      );

      expect(res.success).toBe(true);
      expect(res.data.requiresAcceptance).toBe(false);
      expect(
        legalAcceptanceService.checkCustomerAcceptanceStatus,
      ).toHaveBeenCalledWith('cust-uuid-1');
    });

    it('POST /legal-acceptances debe validar y registrar las aceptaciones para el cliente autenticado', async () => {
      (
        legalAcceptanceService.validateAcceptances as jest.Mock
      ).mockResolvedValue({
        TERMS: { versionId: 'v1', publishedAt: new Date() },
        PRIVACY: { versionId: 'v1', publishedAt: new Date() },
      });
      (
        legalAcceptanceService.recordCustomerAcceptances as jest.Mock
      ).mockResolvedValue(undefined);

      const payload = {
        legalAcceptances: [
          { type: LegalDocType.TERMS, versionId: 'v1', accepted: true },
          { type: LegalDocType.PRIVACY, versionId: 'v1', accepted: true },
        ],
      };

      const res = await authController.submitLegalAcceptances(
        mockCustomerPayload as any,
        payload,
        { ip: '127.0.0.1' } as any,
        'Mozilla/5.0',
      );

      expect(res.success).toBe(true);
      expect(legalAcceptanceService.validateAcceptances).toHaveBeenCalledWith(
        payload.legalAcceptances,
      );
      expect(
        legalAcceptanceService.recordCustomerAcceptances,
      ).toHaveBeenCalledWith(
        'cust-uuid-1',
        payload.legalAcceptances,
        '127.0.0.1',
        'Mozilla/5.0',
      );
    });

    it('POST /register debe invocar el registro con ip del cliente', async () => {
      const mockRegisterDto = {
        fullName: 'Carlos Gómez',
        email: 'carlos@correo.com',
        phone: '+50371234567',
        dui: '01234567-8',
        password: 'Password123!',
        departmentId: 1,
        districtId: 187,
        city: 'San Salvador',
        address: 'Calle Principal #1',
        legalAcceptances: [
          { type: LegalDocType.TERMS, versionId: 'v1', accepted: true },
          { type: LegalDocType.PRIVACY, versionId: 'v1', accepted: true },
        ],
      };

      (customersService.register as jest.Mock).mockResolvedValue({
        customer: {
          id: 'cust-uuid-1',
          fullName: 'Carlos Gómez',
          email: 'carlos@correo.com',
          phone: '+50371234567',
          dui: '01234567-8',
        },
        accessToken: 'mock-access-token',
        rawRefreshToken: 'mock-refresh-token',
        cookieMaxAge: 900,
      });

      const res = await authController.register(
        mockRegisterDto,
        { ip: '127.0.0.1' } as any,
        'Mozilla/5.0',
        {} as any,
      );

      expect(res.success).toBe(true);
      expect(customersService.register).toHaveBeenCalledWith(
        mockRegisterDto,
        'Mozilla/5.0',
        expect.any(String), // ipHash
        '127.0.0.1',
      );
    });
  });

  describe('CustomersAdminController - ERP Legal Evidence', () => {
    it('GET /admin/customers/:id debe incluir legalAcceptances en el detalle', async () => {
      (customersService.findOne as jest.Mock).mockResolvedValue({
        id: 'cust-uuid-1',
        fullName: 'Carlos Gómez',
        email: 'carlos@correo.com',
        phone: '+50371234567',
        dui: '01234567-8',
        isActive: true,
        totalSpent: '100.00',
        totalOrders: 2,
        lastOrderAt: new Date(),
        createdAt: new Date(),
        addresses: [],
      });

      (
        legalAcceptanceService.getCustomerAcceptanceHistory as jest.Mock
      ).mockResolvedValue([
        {
          id: 'acc-1',
          documentType: LegalDocType.TERMS,
          versionId: 'v1',
          acceptedAt: new Date(),
          isCurrent: true,
        },
      ]);

      const res = await adminController.findOne('cust-uuid-1');

      expect(res.success).toBe(true);
      expect(res.data.legalAcceptances).toBeDefined();
      expect(res.data.legalAcceptances).toHaveLength(1);
    });

    it('GET /admin/customers/:id/legal-acceptances debe retornar el historial con vigencia', async () => {
      (
        legalAcceptanceService.getCustomerAcceptanceHistory as jest.Mock
      ).mockResolvedValue([
        {
          id: 'acc-1',
          documentType: LegalDocType.TERMS,
          versionId: 'v1',
          acceptedAt: new Date(),
          isCurrent: true,
        },
        {
          id: 'acc-2',
          documentType: LegalDocType.PRIVACY,
          versionId: 'v0',
          acceptedAt: new Date('2026-08-01'),
          isCurrent: false,
        },
      ]);

      const res = await adminController.getLegalAcceptances('cust-uuid-1');

      expect(res.success).toBe(true);
      expect(res.data).toHaveLength(2);
      expect(res.data[0].isCurrent).toBe(true);
      expect(res.data[1].isCurrent).toBe(false);
    });

    it('GET /admin/customers/:id/legal-acceptances debe incluir publishedAt y historicalContentAvailable (BE-01)', async () => {
      (
        legalAcceptanceService.getCustomerAcceptanceHistory as jest.Mock
      ).mockResolvedValue([
        {
          documentType: LegalDocType.TERMS,
          versionId: 'cf929a8e-9d5a-4686-9d28-526342a3ec79',
          acceptedAt: new Date('2026-11-18T20:30:00.000Z'),
          publishedAt: new Date('2026-11-18T18:00:00.000Z'),
          historicalContentAvailable: true,
        },
      ]);

      const res = await adminController.getLegalAcceptances('cust-uuid-1');

      expect(res.success).toBe(true);
      expect(res.data[0].documentType).toBe('TERMS');
      expect(res.data[0].versionId).toBe(
        'cf929a8e-9d5a-4686-9d28-526342a3ec79',
      );
      expect(res.data[0].acceptedAt).toBeDefined();
      expect(res.data[0].publishedAt).toBeDefined();
      expect(res.data[0].historicalContentAvailable).toBe(true);
    });
  });
});
