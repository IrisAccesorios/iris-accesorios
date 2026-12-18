"use client";

import { useState } from "react";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { ApiRequestError } from "@/lib/api-client";
import { cancelCustomerOrder } from "@/services/orders/orders.service";
import {
  CANCELLATION_CANCEL_LABEL,
  CANCELLATION_CONFIRM_LABEL,
  getCancellationErrorMessage,
  getCancellationSuccessMessage,
  isOrderCancellationAllowed,
  shouldRefreshAfterCancellationError,
} from "@/features/orders/order-cancellation-flow";

type FeedbackType = "success" | "error";

type OrderCancellationActionProps = {
  orderNumber: string;
  canCancel?: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (message: string, type: FeedbackType) => void;
};

export default function OrderCancellationAction({
  orderNumber,
  canCancel,
  onRefresh,
  onFeedback,
}: OrderCancellationActionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOrderCancellationAllowed({ canCancel })) return null;

  const handleConfirm = async () => {
    if (isSubmitting) return;

    setIsSubmitting(true);

    try {
      const response = await cancelCustomerOrder(orderNumber);
      await onRefresh();
      setIsOpen(false);
      onFeedback(
        getCancellationSuccessMessage(response.data?.financialStatus),
        "success",
      );
    } catch (error) {
      const status = error instanceof ApiRequestError ? error.status : 0;

      setIsOpen(false);
      if (shouldRefreshAfterCancellationError(status)) {
        await onRefresh();
      }
      onFeedback(
        error instanceof ApiRequestError
          ? getCancellationErrorMessage(status)
          : "No fue posible cancelar el pedido. Inténtalo nuevamente.",
        "error",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="inline-flex items-center justify-center rounded-md border border-red-200 px-4 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-300 focus:ring-offset-2"
      >
        Cancelar pedido
      </button>

      <ConfirmDialog
        isOpen={isOpen}
        title="¿Cancelar pedido?"
        description="La cancelación puede liberar reservas o iniciar un reembolso pendiente según el estado del pedido. No se confirma un reembolso inmediato."
        confirmLabel={CANCELLATION_CONFIRM_LABEL}
        cancelLabel={CANCELLATION_CANCEL_LABEL}
        variant="danger"
        isLoading={isSubmitting}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setIsOpen(false)}
      />
    </>
  );
}
