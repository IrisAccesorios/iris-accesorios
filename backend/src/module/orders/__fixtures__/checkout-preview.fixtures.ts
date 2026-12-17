export const CHECKOUT_PREVIEW_FIXTURES = {
  HOME_DELIVERY: {
    request: {
      source: 'BUY_NOW',
      items: [
        {
          variantId: '123e4567-e89b-12d3-a456-426614174000',
          quantity: 1,
          priceAtAdded: '25.00',
        },
      ],
      contact: {
        fullName: 'María Pérez',
        email: 'maria.perez@example.com',
        phone: '+50371234567',
      },
      delivery: {
        deliveryType: 'HOME_DELIVERY',
        departmentId: '06',
        districtId: '0614',
        city: 'San Salvador Centro',
        addressLine: 'Colonia Escalón #123',
      },
      paymentMethod: 'WOMPI',
    },
    responses: {
      wompiEnabledSuccess: {
        status: 200,
        body: {
          success: true,
          data: {
            currency: 'USD',
            minimumOnlineAmount: '0.01',
            wompiEligible: true,
            availablePaymentMethods: ['WOMPI'],
            subtotal: '25.00',
            discountTotal: '0.00',
            shippingTotal: '4.00',
            total: '29.00',
            freeShippingApplied: false,
          },
        },
      },
      wompiDisabledPreviewWithoutSelection: {
        status: 200,
        body: {
          success: true,
          data: {
            currency: 'USD',
            minimumOnlineAmount: '0.01',
            wompiEligible: true,
            availablePaymentMethods: [],
            subtotal: '25.00',
            discountTotal: '0.00',
            shippingTotal: '4.00',
            total: '29.00',
            freeShippingApplied: false,
          },
        },
      },
      zeroTotalIneligibleForWompi: {
        status: 422,
        body: {
          success: false,
          error: {
            code: 'PAYMENT_METHOD_NOT_ALLOWED',
            message:
              'El monto mínimo para pagos en línea con Wompi es de 0.01 USD.',
            details: {
              currency: 'USD',
              total: '0.00',
              minimumAmount: '0.01',
              paymentMethod: 'WOMPI',
            },
          },
        },
      },
      payAtStoreRejectedOnHomeDelivery: {
        status: 400,
        body: {
          success: false,
          error: {
            code: 'INVALID_PAYMENT_COMBINATION',
            message:
              'El método PAY_AT_STORE está bloqueado para entregas a domicilio (HOME_DELIVERY); solo se admite en STORE_PICKUP.',
          },
        },
      },
      cardRejectedPermanently: {
        status: 400,
        body: {
          success: false,
          error: {
            code: 'HISTORICAL_PAYMENT_METHOD_DEPRECATED',
            message:
              'El método de pago CARD es histórico de solo lectura y está deshabilitado permanentemente para nuevas compras en Ecommerce.',
          },
        },
      },
    },
  },
  STORE_PICKUP: {
    request: {
      source: 'CART',
      contact: {
        fullName: 'Carlos Gómez',
        email: 'carlos.gomez@example.com',
        phone: '+50379998888',
      },
      delivery: {
        deliveryType: 'STORE_PICKUP',
        branchId: '123e4567-e89b-12d3-a456-426614174888',
      },
      paymentMethod: 'PAY_AT_STORE',
    },
    responses: {
      wompiAndPayAtStoreAuthorized: {
        status: 200,
        body: {
          success: true,
          data: {
            currency: 'USD',
            minimumOnlineAmount: '0.01',
            wompiEligible: true,
            availablePaymentMethods: ['WOMPI', 'PAY_AT_STORE'],
            subtotal: '30.00',
            discountTotal: '5.00',
            shippingTotal: '0.00',
            total: '25.00',
            freeShippingApplied: false,
          },
        },
      },
      payAtStoreDisabledByPolicy: {
        status: 400,
        body: {
          success: false,
          error: {
            code: 'PAY_AT_STORE_DISABLED_BY_POLICY',
            message:
              'El método PAY_AT_STORE no está autorizado actualmente para nuevas compras Ecommerce.',
          },
        },
      },
      wompiDisabledError: {
        status: 400,
        body: {
          success: false,
          error: {
            code: 'WOMPI_PAYMENT_DISABLED',
            message:
              'El pago en línea con Wompi está deshabilitado temporalmente (WOMPI_ENABLED=false).',
          },
        },
      },
      stockConflictError: {
        status: 409,
        body: {
          success: false,
          error: {
            code: 'STOCK_CONFLICT',
            message:
              'Conflicto de disponibilidad: el SKU "SKU-TEST-01" no cuenta con stock disponible suficiente',
            details: {
              variantId: '123e4567-e89b-12d3-a456-426614174000',
              sku: 'SKU-TEST-01',
              requestedQuantity: 2,
              availableStock: 1,
            },
          },
        },
      },
    },
  },
} as const;
