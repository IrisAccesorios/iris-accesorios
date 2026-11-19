"use client";

import { useCallback, useEffect, useState } from "react";

import {
  getPuntoVentaServices,
} from "../services/punto-venta.service";
import type {
  CartLine,
  Discount,
  PaymentMethod,
  PuntoVentaService,
} from "../types/punto-venta.types";

export function usePuntoVenta() {
  const [search, setSearch] = useState("");

  const [cart, setCart] = useState<
    readonly CartLine[]
  >([]);

  const [discount, setDiscount] =
    useState<Discount | null>(null);

  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod | null>(null);

  const [services, setServices] = useState<
    readonly PuntoVentaService[]
  >([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] =
    useState<string | null>(null);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const loadPuntoVentaData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const servicesResponse =
        await getPuntoVentaServices();

      setServices(servicesResponse);
    } catch {
      setError(
        "No se pudo cargar la información de Punto de Venta.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPuntoVentaData();
  }, [loadPuntoVentaData]);

  return {
    search,
    setSearch,

    services,

    cart,
    setCart,

    discount,
    setDiscount,

    paymentMethod,
    setPaymentMethod,

    loading,
    error,
    clearError,
    loadPuntoVentaData,
  };
}

export type UsePuntoVentaReturn =
  ReturnType<typeof usePuntoVenta>;