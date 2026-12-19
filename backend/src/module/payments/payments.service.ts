import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { Payment } from './entities/payment.entity';
import { Order } from '../orders/entities/order.entity';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { ProcessCardPaymentDto } from './dto/process-card-payment.dto';
import { RequestRefundDto } from './dto/request-refund.dto';
import {
  ReconcilePaymentDto,
  ReconciliationAction,
} from './dto/reconcile-payment.dto';
import { PaymentStatus } from './enums/payment-status.enum';
import { PaymentMethod } from './enums/payment-method.enum';
import {
  PaymentTransitionOrigin,
  VerifiedWompiPaymentEvidence,
} from './wompi/domain/wompi-domain.contracts';

@Injectable()
export class PaymentsService {
  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
  ) {}

  /**
   * Crea un pago inicial en estado PENDING asociado a una orden.
   * Captura el total verificado del backend (order.totalAmount).
   */
  async createPayment(
    createPaymentDto: CreatePaymentDto,
    externalManager?: EntityManager,
  ): Promise<Payment> {
    const manager = externalManager || this.paymentRepository.manager;

    return await manager.transaction(async (transactionalEntityManager) => {
      const { orderId, paymentMethod, currency } = createPaymentDto;

      // 1. Verificar si la orden existe
      const order = await transactionalEntityManager.findOne(Order, {
        where: { id: orderId },
      });
      if (!order) {
        throw new NotFoundException(`Orden con ID ${orderId} no encontrada`);
      }

      // 2. Verificar si ya existe un pago para esta orden
      const existingPayment = await transactionalEntityManager.findOne(
        Payment,
        {
          where: { orderId },
        },
      );
      if (existingPayment) {
        throw new ConflictException(
          `Ya existe un pago registrado para la orden con ID ${orderId}`,
        );
      }

      // 3. Crear el pago en estado PENDING capturando amount directamente de order.totalAmount
      const payment = transactionalEntityManager.create(Payment, {
        orderId,
        order,
        paymentMethod,
        status: PaymentStatus.PENDING,
        amount: order.totalAmount,
        currency: currency || 'USD',
      });

      return await transactionalEntityManager.save(Payment, payment);
    });
  }

  /**
   * Procesa la confirmación de un pago con tarjeta transicionándolo a APPROVED o FAILED.
   */
  async processCardPayment(
    paymentId: string,
    dto: ProcessCardPaymentDto,
    externalManager?: EntityManager,
  ): Promise<Payment> {
    const manager = externalManager || this.paymentRepository.manager;

    return await manager.transaction(async (transactionalEntityManager) => {
      const payment = await transactionalEntityManager.findOne(Payment, {
        where: { id: paymentId },
      });
      if (!payment) {
        throw new NotFoundException(`Pago con ID ${paymentId} no encontrado`);
      }

      if (payment.paymentMethod === PaymentMethod.WOMPI) {
        throw new BadRequestException(
          'Los pagos con método WOMPI no pueden procesarse ni aprobarse mediante el endpoint legado process-card.',
        );
      }

      if (payment.status !== PaymentStatus.PENDING) {
        throw new BadRequestException(
          `No se puede procesar el pago con estado ${payment.status}. Solo se pueden procesar pagos PENDIENTES.`,
        );
      }

      const isApproved = dto.responseCode ? dto.responseCode === '00' : true;

      if (isApproved) {
        return await this.markAsApprovedInternal(
          payment,
          dto,
          transactionalEntityManager,
        );
      } else {
        return await this.markAsFailedInternal(
          payment,
          dto,
          transactionalEntityManager,
        );
      }
    });
  }

  /**
   * Emite una solicitud formal de reembolso hacia la pasarela desacoplada del ciclo de stock.
   */
  async requestRefund(
    paymentId: string,
    dto: RequestRefundDto = {},
    externalManager?: EntityManager,
  ): Promise<{
    payment: Payment;
    gatewayStatus: 'APPROVED' | 'PENDING' | 'FAILED';
    message: string;
  }> {
    const manager = externalManager || this.paymentRepository.manager;

    return await manager.transaction(async (tx) => {
      const payment = await tx.findOne(Payment, {
        where: { id: paymentId },
      });
      if (!payment) {
        throw new NotFoundException(`Pago con ID ${paymentId} no encontrado`);
      }

      if (payment.paymentMethod === PaymentMethod.WOMPI) {
        throw new BadRequestException({
          code: 'WOMPI_SIMULATED_REFUND_NOT_SUPPORTED',
          message:
            'El reembolso simulado o automático no está soportado para pagos WOMPI.',
        });
      }

      if (payment.status === PaymentStatus.REFUNDED) {
        return {
          payment,
          gatewayStatus: 'APPROVED',
          message:
            'El pago ya se encuentra completamente reembolsado (operación idempotente)',
        };
      }

      if (payment.status === PaymentStatus.REFUND_PENDING) {
        return {
          payment,
          gatewayStatus: 'PENDING',
          message:
            'La solicitud de reembolso ya se encuentra registrada en estado REFUND_PENDING',
        };
      }

      this.validateTransition(payment.status, PaymentStatus.REFUND_PENDING);

      const idempotencyKey =
        dto.idempotencyKey ||
        payment.refundIdempotencyKey ||
        `ref-key-${payment.orderId}-${Date.now()}`;

      payment.status = PaymentStatus.REFUND_PENDING;
      payment.refundPendingAt = new Date();
      payment.refundReference = null;
      payment.refundedAt = null;
      payment.refundIdempotencyKey = idempotencyKey;
      if (dto.reason) {
        payment.refundReason = dto.reason;
      }

      if (dto.simulateGateway === 'FAIL') {
        payment.status = PaymentStatus.REFUND_FAILED;
        payment.refundFailedReason =
          'Pasarela bancaria rechazó la devolución: Error 502 / Fondos en balance de liquidación insuficientes';
        await tx.save(Payment, payment);
        return {
          payment,
          gatewayStatus: 'FAILED',
          message:
            'La solicitud de reembolso fue rechazada por la pasarela externa',
        };
      }

      payment.refundFailedReason = null;
      await tx.save(Payment, payment);
      return {
        payment,
        gatewayStatus: 'PENDING',
        message:
          'Solicitud de reembolso registrada en estado REFUND_PENDING; pendiente de liquidación verificada',
      };
    });
  }

  /**
   * Mecanismo de conciliación para operaciones y soporte técnico sobre pagos en REFUND_PENDING o REFUND_FAILED.
   */
  async reconcilePayment(
    paymentId: string,
    dto: ReconcilePaymentDto,
    externalManager?: EntityManager,
  ): Promise<Payment> {
    const manager = externalManager || this.paymentRepository.manager;

    return await manager.transaction(async (tx) => {
      const payment = await tx.findOne(Payment, {
        where: { id: paymentId },
      });
      if (!payment) {
        throw new NotFoundException(`Pago con ID ${paymentId} no encontrado`);
      }

      if (payment.paymentMethod === PaymentMethod.WOMPI) {
        throw new BadRequestException({
          code: 'WOMPI_LEGACY_RECONCILE_NOT_SUPPORTED',
          message:
            'La conciliación manual legada no está soportada para pagos WOMPI; requiere verificación bancaria oficial.',
        });
      }

      if (
        payment.status !== PaymentStatus.REFUND_PENDING &&
        payment.status !== PaymentStatus.REFUND_FAILED
      ) {
        throw new BadRequestException(
          `Solo se pueden conciliar pagos en estado REFUND_PENDING o REFUND_FAILED. El estado actual es ${payment.status}.`,
        );
      }

      if (dto.action === ReconciliationAction.MANUAL_REFUND) {
        if (!dto.manualReference || dto.manualReference.trim() === '') {
          throw new BadRequestException(
            'Para la acción MANUAL_REFUND es obligatorio proporcionar la referencia bancaria o externa (manualReference)',
          );
        }
        payment.status = PaymentStatus.REFUNDED;
        payment.refundReference = dto.manualReference.trim();
        payment.refundedAt = new Date();
        payment.refundFailedReason = null;
        if (dto.notes) {
          payment.refundReason = payment.refundReason
            ? `${payment.refundReason} | Conciliación manual: ${dto.notes}`
            : `Conciliación manual: ${dto.notes}`;
        }
      } else if (dto.action === ReconciliationAction.RETRY_GATEWAY) {
        payment.status = PaymentStatus.REFUND_PENDING;
        payment.refundPendingAt = new Date();
        payment.refundReference = null;
        payment.refundedAt = null;
        payment.refundFailedReason = null;
        if (dto.notes) {
          payment.refundReason = payment.refundReason
            ? `${payment.refundReason} | Reintento solicitado: ${dto.notes}`
            : `Reintento de reembolso solicitado: ${dto.notes}`;
        }
      } else if (dto.action === ReconciliationAction.MARK_FAILED) {
        payment.status = PaymentStatus.REFUND_FAILED;
        payment.refundFailedReason =
          dto.notes || 'Confirmado como fallido por el operador de operaciones';
      }

      return await tx.save(Payment, payment);
    });
  }

  /**
   * Consulta pagos con solicitudes de reembolso pendientes de conciliación operativa.
   */
  async getPendingReconciliations(): Promise<Payment[]> {
    return await this.paymentRepository.find({
      where: [
        { status: PaymentStatus.REFUND_PENDING },
        { status: PaymentStatus.REFUND_FAILED },
      ],
      relations: ['order'],
      order: { updatedAt: 'DESC' },
    });
  }

  /**
   * Transiciona un pago a APPROVED (bloquea WOMPI sin evidencia bancaria verificada).
   */
  async markAsApproved(
    paymentId: string,
    details: Partial<Payment>,
    externalManager?: EntityManager,
    verifiedEvidence?: VerifiedWompiPaymentEvidence,
  ): Promise<Payment> {
    const manager = externalManager || this.paymentRepository.manager;
    return await manager.transaction(async (transactionalEntityManager) => {
      const payment = await transactionalEntityManager.findOne(Payment, {
        where: { id: paymentId },
      });
      if (!payment) {
        throw new NotFoundException(`Pago con ID ${paymentId} no encontrado`);
      }
      return await this.markAsApprovedInternal(
        payment,
        details,
        transactionalEntityManager,
        verifiedEvidence,
      );
    });
  }

  /**
   * Transiciona un pago a FAILED
   */
  async markAsFailed(
    paymentId: string,
    details: Partial<Payment>,
    externalManager?: EntityManager,
  ): Promise<Payment> {
    const manager = externalManager || this.paymentRepository.manager;
    return await manager.transaction(async (transactionalEntityManager) => {
      const payment = await transactionalEntityManager.findOne(Payment, {
        where: { id: paymentId },
      });
      if (!payment) {
        throw new NotFoundException(`Pago con ID ${paymentId} no encontrado`);
      }
      return await this.markAsFailedInternal(
        payment,
        details,
        transactionalEntityManager,
      );
    });
  }

  /**
   * Transiciona un pago a CANCELLED
   */
  async markAsCancelled(
    paymentId: string,
    externalManager?: EntityManager,
  ): Promise<Payment> {
    const manager = externalManager || this.paymentRepository.manager;
    return await manager.transaction(async (transactionalEntityManager) => {
      const payment = await transactionalEntityManager.findOne(Payment, {
        where: { id: paymentId },
      });
      if (!payment) {
        throw new NotFoundException(`Pago con ID ${paymentId} no encontrado`);
      }

      this.validateTransition(payment.status, PaymentStatus.CANCELLED);

      payment.status = PaymentStatus.CANCELLED;

      return await transactionalEntityManager.save(Payment, payment);
    });
  }

  /**
   * Transiciona un pago a REFUNDED
   */
  async markAsRefunded(
    paymentId: string,
    externalManager?: EntityManager,
  ): Promise<Payment> {
    const manager = externalManager || this.paymentRepository.manager;
    return await manager.transaction(async (transactionalEntityManager) => {
      const payment = await transactionalEntityManager.findOne(Payment, {
        where: { id: paymentId },
      });
      if (!payment) {
        throw new NotFoundException(`Pago con ID ${paymentId} no encontrado`);
      }

      if (payment.paymentMethod === PaymentMethod.WOMPI) {
        throw new BadRequestException({
          code: 'WOMPI_SIMULATED_REFUND_NOT_SUPPORTED',
          message:
            'El reembolso simulado o manual no está soportado para pagos WOMPI.',
        });
      }

      this.validateTransition(payment.status, PaymentStatus.REFUNDED);

      payment.status = PaymentStatus.REFUNDED;
      payment.refundedAt = new Date();

      return await transactionalEntityManager.save(Payment, payment);
    });
  }

  /**
   * Obtiene un pago por ID
   */
  async findOne(id: string): Promise<Payment> {
    const payment = await this.paymentRepository.findOne({
      where: { id },
      relations: ['order'],
    });
    if (!payment) {
      throw new NotFoundException(`Pago con ID ${id} no encontrado`);
    }
    return payment;
  }

  // --- MÉTODOS INTERNOS Y MÁQUINA DE ESTADOS FINANCIERA ---

  private assertAllowedApprovalOrigin(
    payment: Payment,
    verifiedEvidence?: VerifiedWompiPaymentEvidence,
  ): void {
    if (payment.paymentMethod !== PaymentMethod.WOMPI) {
      return;
    }

    const isAllowedOrigin =
      verifiedEvidence &&
      (verifiedEvidence.source ===
        PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API ||
        verifiedEvidence.source ===
          PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API) &&
      typeof verifiedEvidence.transactionId === 'string' &&
      verifiedEvidence.transactionId.trim().length > 0 &&
      typeof verifiedEvidence.authorizationCode === 'string' &&
      verifiedEvidence.authorizationCode.trim().length > 0 &&
      Number.isInteger(verifiedEvidence.verifiedAmountCents) &&
      verifiedEvidence.verifiedAmountCents > 0;

    if (!isAllowedOrigin) {
      throw new ForbiddenException({
        code: 'PAYMENT_APPROVAL_EVIDENCE_REQUIRED',
        message:
          'Los pagos WOMPI no pueden aprobarse manualmente sin evidencia bancaria externa verificada.',
      });
    }
  }

  private async markAsApprovedInternal(
    payment: Payment,
    details: Partial<Payment>,
    manager: EntityManager,
    verifiedEvidence?: VerifiedWompiPaymentEvidence,
  ): Promise<Payment> {
    this.assertAllowedApprovalOrigin(payment, verifiedEvidence);
    this.validateTransition(payment.status, PaymentStatus.APPROVED);

    payment.status = PaymentStatus.APPROVED;
    payment.approvedAt = new Date();

    if (details.cardLastFour) payment.cardLastFour = details.cardLastFour;
    if (details.cardBrand) payment.cardBrand = details.cardBrand;
    if (details.transactionId) payment.transactionId = details.transactionId;
    if (details.externalReference)
      payment.externalReference = details.externalReference;
    if (details.responseCode) payment.responseCode = details.responseCode;

    return await manager.save(Payment, payment);
  }

  private async markAsFailedInternal(
    payment: Payment,
    details: Partial<Payment>,
    manager: EntityManager,
  ): Promise<Payment> {
    this.validateTransition(payment.status, PaymentStatus.FAILED);

    payment.status = PaymentStatus.FAILED;
    payment.failedAt = new Date();

    if (details.responseCode) payment.responseCode = details.responseCode;
    if (details.transactionId) payment.transactionId = details.transactionId;
    if (details.externalReference)
      payment.externalReference = details.externalReference;

    return await manager.save(Payment, payment);
  }

  /**
   * Control estricto de transiciones de estados de pago.
   */
  public validateTransition(
    current: PaymentStatus,
    target: PaymentStatus,
  ): void {
    if (current === target) return;

    // Ningún estado puede revertirse a PENDING
    if (target === PaymentStatus.PENDING) {
      throw new BadRequestException(
        `No se puede revertir un pago al estado PENDING desde el estado actual ${current}`,
      );
    }

    // Regla de cancelación o falla solo permitida desde PENDING
    if (
      target === PaymentStatus.CANCELLED &&
      current !== PaymentStatus.PENDING
    ) {
      throw new BadRequestException(
        `No se puede cancelar el pago desde el estado ${current}`,
      );
    }

    if (target === PaymentStatus.FAILED && current !== PaymentStatus.PENDING) {
      throw new BadRequestException(
        `No se puede fallar el pago desde el estado ${current}`,
      );
    }

    if (
      target === PaymentStatus.APPROVED &&
      current !== PaymentStatus.PENDING
    ) {
      throw new BadRequestException(
        `No se puede aprobar el pago desde el estado ${current}`,
      );
    }

    // Solicitud formal de reembolso permitida desde APPROVED o REFUND_FAILED (reintento)
    if (target === PaymentStatus.REFUND_PENDING) {
      if (
        current !== PaymentStatus.APPROVED &&
        current !== PaymentStatus.REFUND_FAILED
      ) {
        throw new BadRequestException(
          `No se puede transicionar a REFUND_PENDING desde el estado ${current}. Debe estar APPROVED o REFUND_FAILED.`,
        );
      }
    }

    // Un reembolso solo es válido desde APPROVED, REFUND_PENDING o REFUND_FAILED
    if (target === PaymentStatus.REFUNDED) {
      if (
        current !== PaymentStatus.APPROVED &&
        current !== PaymentStatus.REFUND_PENDING &&
        current !== PaymentStatus.REFUND_FAILED
      ) {
        throw new BadRequestException(
          `No se puede reembolsar el pago desde el estado ${current}. Primero debe estar APROBADO o en proceso de reembolso.`,
        );
      }
    }

    if (target === PaymentStatus.REFUND_FAILED) {
      if (
        current !== PaymentStatus.REFUND_PENDING &&
        current !== PaymentStatus.APPROVED
      ) {
        throw new BadRequestException(
          `No se puede marcar reembolso fallido desde el estado ${current}.`,
        );
      }
    }

    // Impedir cualquier transición desde estados terminales (FAILED, CANCELLED, REFUNDED)
    const terminalStates = [
      PaymentStatus.FAILED,
      PaymentStatus.CANCELLED,
      PaymentStatus.REFUNDED,
    ];
    if (terminalStates.includes(current)) {
      throw new BadRequestException(
        `El pago se encuentra en un estado terminal (${current}) y no se puede modificar.`,
      );
    }
  }
}
