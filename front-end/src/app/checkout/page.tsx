"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/hooks/cart/useCart";
import { createCheckout, CheckoutError, getCheckoutErrorMessage, getCheckoutPreview } from "@/services/checkout/checkout.service";
import type { CheckoutPreviewRequest, CheckoutPreviewResponse, CheckoutRequest, DeliveryType, PaymentMethod } from "@/types/checkout/checkout.types";
import AccordionStep from "@/components/checkout/AccordionStep";
import CheckoutContact from "@/components/checkout/CheckoutContact";
import CheckoutShipping from "@/components/checkout/CheckoutShipping";
import CheckoutPayment from "@/components/checkout/CheckoutPayment";
import CheckoutSummary, { type CheckoutSummaryItem } from "@/components/checkout/CheckoutSummary";
import CheckoutErrorDialog from "@/components/checkout/CheckoutErrorDialog";
import type { CardData, CheckoutFormValues, CheckoutIssue, CheckoutStep, ContactData, ShippingData } from "@/components/checkout/Checkout.types";
import {
  BRANCH_REQUIRED,
  CONTACT_FIELDS,
  INCOMPATIBLE_PAYMENT,
  PAYMENT_FIELDS,
  validateContact,
  validatePayment,
  validateShipping,
} from "@/components/checkout/Checkout.validation";
import { CHECKOUT_FAILURE, toCheckoutIssue } from "@/components/checkout/Checkout.errors";
import { readAccessToken, readAuthSessionIdentity, readSessionUser, subscribeToAuthSession } from "@/lib/auth-session";
import LegalAcceptanceFields from "@/features/legal-acceptance/LegalAcceptanceFields";
import LegalReacceptance from "@/features/legal-acceptance/LegalReacceptance";
import { LEGAL_ACCEPTANCE_REQUIRED_EVENT, LEGAL_DOCUMENT_TYPES, type AcceptedLegalVersions } from "@/features/legal-acceptance/legal-acceptance";
import { createLegalDraft } from "@/features/legal-acceptance/legal-navigation";
import { useLegalAcceptances } from "@/features/legal-acceptance/useLegalAcceptances";
import { clearBuyNowSelection, readBuyNowSelection, type BuyNowSelection } from "@/lib/buy-now";

const STEP_ORDER: CheckoutStep[] = ["contact", "shipping", "payment"];
const STEP_TITLES: Record<CheckoutStep, string> = {
  contact: "Contacto",
  shipping: "Opciones de envío",
  payment: "Método de pago",
};

type CheckoutOrigin = "checkout" | "checkout-buy-now";
type CheckoutDraft = CheckoutFormValues & {
  owner: string | null;
  step: CheckoutStep | null;
  accepted: AcceptedLegalVersions;
  idempotencyKey: string;
};

const legalDraft = createLegalDraft<CheckoutDraft>();
const emptyShipping: ShippingData = {
  departmentId: "", districtId: "", addressLine: "", city: "", branchId: "", saveInfo: false,
};

type CheckoutInitial = {
  origin: CheckoutOrigin;
  draft?: CheckoutDraft;
  contact: ContactData;
  selection: BuyNowSelection | null;
};

function readInitialCheckout(): CheckoutInitial {
  const directPurchase = new URLSearchParams(window.location.search).get("source") === "buy-now";
  const origin = directPurchase ? "checkout-buy-now" : "checkout";
  const user = (readAccessToken() ? readSessionUser() : null) as
    (Partial<ContactData> & { id?: string | number; nombre?: string }) | null;
  const saved = legalDraft.take(origin);
  const owner = user?.id == null ? null : String(user.id);
  const draft = saved && saved.owner === owner ? saved : undefined;

  return {
    origin,
    draft,
    selection: directPurchase ? readBuyNowSelection() : null,
    contact: draft?.contact ?? {
      fullName: user?.fullName ?? user?.nombre ?? "",
      email: user?.email ?? "",
      dui: (user?.dui ?? "").replace(/\D/g, "").slice(0, 9),
      phone: user?.phone ?? "",
    },
  };
}

export default function CheckoutPage() {
  const [initial, setInitial] = useState<CheckoutInitial>();
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setInitial(readInitialCheckout());
    });
    return () => { active = false; };
  }, []);

  return initial ? <CheckoutForm initial={initial} /> : <main className="min-h-screen bg-white" aria-busy="true" />;
}

function deliveryFor(type: DeliveryType, shipping: ShippingData) {
  return type === "STORE_PICKUP"
    ? { branchId: shipping.branchId }
    : {
        departmentId: shipping.departmentId,
        districtId: shipping.districtId,
        addressLine: shipping.addressLine,
        city: shipping.city,
      };
}

function firstDetailsIssue(contact: ContactData, type: DeliveryType, shipping: ShippingData): CheckoutIssue | undefined {
  const errors = validateContact(contact);
  for (const field of Object.keys(CONTACT_FIELDS) as (keyof ContactData)[]) {
    const message = errors[field];
    if (message) return { step: "contact", field: CONTACT_FIELDS[field], message };
  }

  const shippingIssue = validateShipping(type, shipping);
  if (shippingIssue) return { step: "shipping", ...shippingIssue };
}

type PreviewResult = {
  request: CheckoutPreviewRequest;
  revision: number;
  data?: CheckoutPreviewResponse;
  error?: string;
};

function CheckoutForm({ initial }: { initial: CheckoutInitial }) {
  const { origin, draft, selection: buyNowSelection } = initial;
  const router = useRouter();
  const { clearCart, items, totalItems, subtotal, discountTotal, total, isSyncing } = useCart();
  const sessionIdentity = useSyncExternalStore(subscribeToAuthSession, readAuthSessionIdentity, () => null);
  const [currentStep, setCurrentStep] = useState<CheckoutStep | null>(draft ? draft.step : "contact");
  const [deliveryType, setDeliveryType] = useState<DeliveryType>(draft?.deliveryType ?? "HOME_DELIVERY");
  const [contact, setContact] = useState(initial.contact);
  const [shipping, setShipping] = useState(draft?.shipping ?? emptyShipping);
  const [method, setMethod] = useState<PaymentMethod | null>(draft?.method ?? null);
  const [issue, setIssue] = useState<CheckoutIssue>();
  const [lastIssue, setLastIssue] = useState<CheckoutIssue>();
  const [focusRequest, setFocusRequest] = useState<CheckoutIssue>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const [idempotencyKey] = useState(() => draft?.idempotencyKey ?? crypto.randomUUID());
  const guestLegal = useLegalAcceptances(LEGAL_DOCUMENT_TYPES, !sessionIdentity && currentStep === "payment", draft?.accepted);

  const missingSelection = origin === "checkout-buy-now" && !buyNowSelection;
  const detailsIssue = firstDetailsIssue(contact, deliveryType, shipping);
  const canPreview = !detailsIssue && !missingSelection && Boolean(buyNowSelection || (!isSyncing && totalItems));
  const previewRequest = useMemo<CheckoutPreviewRequest>(() => ({
    source: buyNowSelection ? "BUY_NOW" : "CART",
    ...(buyNowSelection ? { items: [buyNowSelection.item] } : {}),
    contact,
    deliveryType,
    delivery: deliveryFor(deliveryType, shipping),
    paymentMethod: method ?? "CARD",
  }), [buyNowSelection, contact, deliveryType, shipping, method]);

  const [previewRevision, setPreviewRevision] = useState(0);
  const [previewResult, setPreviewResult] = useState<PreviewResult>();
  const currentPreview = canPreview && previewResult?.request === previewRequest &&
    previewResult.revision === previewRevision ? previewResult : undefined;

  useEffect(() => {
    if (!canPreview) return;

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      try {
        const data = await getCheckoutPreview(previewRequest, controller.signal);
        if (!controller.signal.aborted) {
          setPreviewResult({ request: previewRequest, revision: previewRevision, data });
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setPreviewResult({
            request: previewRequest,
            revision: previewRevision,
            error: error instanceof Error ? getCheckoutErrorMessage(error) : "No se pudo actualizar el resumen del pedido.",
          });
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [canPreview, previewRequest, previewRevision]);

  useEffect(() => {
    if (!focusRequest) return;
    const frame = window.requestAnimationFrame(() => {
      const target = focusRequest.field ? document.getElementById(focusRequest.field) : null;
      if (target && target.getClientRects().length && !target.matches(":disabled")) {
        if (focusRequest.field === PAYMENT_FIELDS.legal && target.querySelector("input:not(:disabled)")) {
          target.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus();
        } else {
          target.focus();
        }
      } else if (focusRequest.step) {
        document.getElementById(`checkout-step-header-${STEP_ORDER.indexOf(focusRequest.step) + 1}`)?.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusRequest]);

  function reportIssue(next: CheckoutIssue) {
    setLastIssue(next);
    setIssue((current) => current ?? next);
  }

  function acceptIssue() {
    if (!issue) return;
    setIssue(undefined);
    if (issue.step) setCurrentStep(issue.step);
    setFocusRequest({ ...issue });
  }

  function saveForLegalDocument(accepted: AcceptedLegalVersions) {
    if (submitting.current) return;
    const user = readAccessToken() ? readSessionUser() : null;
    legalDraft.save(origin, {
      owner: user?.id == null ? null : String(user.id),
      step: currentStep,
      contact,
      deliveryType,
      shipping,
      method,
      accepted,
      idempotencyKey,
    });
  }

  function selectDelivery(type: DeliveryType) {
    setDeliveryType(type);
    if (type === "HOME_DELIVERY" && method === "PAY_AT_STORE") setMethod(null);
  }

  function selectMethod(next: PaymentMethod) {
    if (next === "PAY_AT_STORE" && deliveryType === "HOME_DELIVERY") {
      reportIssue(detailsIssue ?? { message: INCOMPATIBLE_PAYMENT, step: "shipping", field: "checkout-store-pickup" });
      return;
    }
    setMethod(next);
  }

  function findOrderIssue(): CheckoutIssue | undefined {
    if (missingSelection) {
      return { message: "No encontramos el producto seleccionado. Vuelve al catálogo e intenta nuevamente.", field: "checkout-summary" };
    }
    if (!buyNowSelection && !totalItems) {
      return { message: "Añade un producto a tu carrito antes de finalizar la compra.", field: "checkout-summary" };
    }
  }

  function continueToPayment() {
    const next = detailsIssue ?? findOrderIssue();
    if (next) reportIssue(next);
    else setCurrentStep("payment");
  }

  async function handleFinalCheckout(card: CardData) {
    if (submitting.current || issue) return;
    if (detailsIssue) {
      reportIssue(detailsIssue);
      return;
    }

    const paymentIssue = validatePayment(method, deliveryType, card);
    if (paymentIssue || !method) {
      if (paymentIssue) reportIssue({ step: "payment", ...paymentIssue });
      return;
    }

    const isAuthenticated = Boolean(readAccessToken());
    if (!isAuthenticated && !guestLegal.ready) {
      reportIssue({
        step: "payment",
        field: PAYMENT_FIELDS.legal,
        message: guestLegal.loading ? "Espera a que carguen los documentos legales." :
          guestLegal.error ? "No se pudieron cargar los documentos legales. Intenta de nuevo." :
          "Acepta los términos y la política de privacidad para finalizar la compra.",
      });
      return;
    }

    const orderIssue = findOrderIssue();
    if (orderIssue) {
      reportIssue(orderIssue);
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    setLastIssue(undefined);

    const checkoutData = {
      customerType: isAuthenticated ? ("REGISTERED" as const) : ("GUEST" as const),
      ...(!isAuthenticated ? { legalAcceptances: guestLegal.acceptances } : {}),
      contact,
      deliveryType,
      delivery: deliveryFor(deliveryType, shipping),
      paymentMethod: method,
      saveAddress: deliveryType === "HOME_DELIVERY" && shipping.saveInfo,
      ...(method === "CARD" ? { card } : {}),
    };
    const checkoutRequest: CheckoutRequest = buyNowSelection
      ? { ...checkoutData, source: "BUY_NOW", items: [buyNowSelection.item] }
      : { ...checkoutData, source: "CART" };

    try {
      const response = await createCheckout(checkoutRequest, idempotencyKey);

      if (response.guestOrderAccessToken) {
        sessionStorage.setItem("guestOrderAccessToken", response.guestOrderAccessToken);
      }

      if (buyNowSelection) clearBuyNowSelection();
      else await clearCart();

      router.push(`/checkout/confirmacion?orderNumber=${encodeURIComponent(response.orderNumber)}&customerType=${isAuthenticated ? "AUTHENTICATED" : "GUEST"}`);
    } catch (error) {
      if (error instanceof CheckoutError) {
        if (error.code === "LEGAL_DOCUMENT_VERSION_CHANGED") guestLegal.reload();
        if (error.code === "LEGAL_REACCEPTANCE_REQUIRED") {
          window.dispatchEvent(new Event(LEGAL_ACCEPTANCE_REQUIRED_EVENT));
        }
        if (error.code === "PRICE_CHANGED") setPreviewRevision((value) => value + 1);
        reportIssue(toCheckoutIssue(error.code, error.message, error.details));
      } else {
        reportIssue({ message: CHECKOUT_FAILURE });
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  const buyNowSubtotal = buyNowSelection ? buyNowSelection.originalUnitPrice * buyNowSelection.item.quantity : 0;
  const buyNowTotal = buyNowSelection ? buyNowSelection.unitPrice * buyNowSelection.item.quantity : 0;
  const fallbackShipping = deliveryType === "HOME_DELIVERY" ? 4 : 0;
  const cartSummary: CheckoutPreviewResponse = {
    subtotal: (buyNowSelection ? buyNowSubtotal : subtotal).toFixed(2),
    discountTotal: (buyNowSelection ? Math.max(0, buyNowSubtotal - buyNowTotal) : discountTotal).toFixed(2),
    shippingTotal: fallbackShipping.toFixed(2),
    total: ((buyNowSelection ? buyNowTotal : total) + fallbackShipping).toFixed(2),
    freeShippingApplied: deliveryType === "STORE_PICKUP",
  };
  const summaryItems: CheckoutSummaryItem[] = buyNowSelection
    ? [{ id: buyNowSelection.item.variantId, name: buyNowSelection.productName, imageUrl: buyNowSelection.imageUrl, quantity: buyNowSelection.item.quantity, total: buyNowTotal }]
    : items.map((item) => ({ id: item.id, name: item.nombre, imageUrl: item.imagenUrl, quantity: item.quantity, total: item.totalLinea }));

  return (
    <>
      {sessionIdentity && (
        <div id={PAYMENT_FIELDS.legal} tabIndex={-1}>
          <LegalReacceptance origin={origin} onOpenDocument={saveForLegalDocument} initialAccepted={draft?.accepted} />
        </div>
      )}

      <main className="min-h-screen bg-white">
        <div className="mx-auto max-w-[1180px] px-5 py-10">
          <div className="grid gap-6 lg:items-start lg:grid-cols-[1fr_340px]">
            <section className="flex flex-col gap-4">
              {STEP_ORDER.map((step, index) => (
                <AccordionStep
                  key={step}
                  index={index + 1}
                  title={STEP_TITLES[step]}
                  isOpen={currentStep === step}
                  isComplete={false}
                  onToggle={() => setCurrentStep((previous) => previous === step ? null : step)}
                >
                  {step === "contact" && (
                    <CheckoutContact data={contact} onDataChange={setContact} invalidField={lastIssue?.field} />
                  )}
                  {step === "shipping" && (
                    <CheckoutShipping
                      deliveryType={deliveryType}
                      onDeliveryTypeChange={selectDelivery}
                      onDataChange={setShipping}
                      initialData={draft?.shipping}
                      branchError={lastIssue?.field === "branchId" ? BRANCH_REQUIRED : undefined}
                    />
                  )}
                  {step === "payment" && (
                    <CheckoutPayment
                      method={method}
                      onMethodChange={selectMethod}
                      onContinue={handleFinalCheckout}
                      onFieldChange={(field) => setLastIssue((previous) => previous?.field === field ? undefined : previous)}
                      isSubmitting={isSubmitting}
                      invalidField={lastIssue?.field}
                      validationMessage={lastIssue?.message}
                      confirmationFields={!sessionIdentity && (
                        <div id={PAYMENT_FIELDS.legal} tabIndex={-1}>
                          <LegalAcceptanceFields
                            legal={guestLegal}
                            disabled={isSubmitting}
                            origin={origin}
                            onOpenDocument={() => saveForLegalDocument(guestLegal.accepted)}
                          />
                        </div>
                      )}
                    />
                  )}
                </AccordionStep>
              ))}
            </section>

            <CheckoutSummary
              preview={currentPreview?.data ?? cartSummary}
              previewError={currentPreview?.error}
              items={summaryItems}
              onContinue={continueToPayment}
            />
          </div>
        </div>
        {issue && <CheckoutErrorDialog message={issue.message} onAccept={acceptIssue} />}
      </main>
    </>
  );
}
