"use client";

import {
  CheckCircle2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import AddressModal, {
  type AddressModalMode,
  type AddressModalSubmitValues,
} from "@/components/addresses/AddressModal";
import { useAddresses } from "@/hooks/addresses/useAddresses";
import { useCustomerProfile } from "@/hooks/profile/useCustomerProfile";
import type {
  CreateAddressRequest,
  CustomerAddress,
  UpdateAddressRequest,
} from "@/types/addresses/address.types";
import AccountPageHeader from "@/components/account/AccountPageHeader";

function AddressCardSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 2 }, (_, index) => (
        <div
          key={index}
          className="flex min-h-[116px] animate-pulse gap-4 rounded-md bg-[#F1F0FF] px-4 py-3 sm:px-5"
        >
          <div className="h-9 w-9 shrink-0 rounded-full bg-[#DDE5FF]" />

          <div className="min-w-0 flex-1">
            <div className="h-4 w-24 rounded bg-[#D7D6F5]" />
            <div className="mt-3 h-3 w-36 rounded bg-[#D7D6F5]" />
            <div className="mt-2 h-3 w-48 max-w-full rounded bg-[#D7D6F5]" />
            <div className="mt-2 h-3 w-64 max-w-full rounded bg-[#D7D6F5]" />
          </div>
        </div>
      ))}
    </div>
  );
}

function getAddressLocationLines(address: CustomerAddress) {
  const city = address.city?.trim();
  const districtLine = [
    address.district?.name,
    address.department?.name,
  ].filter(Boolean);

  return {
    city,
    districtLine:
      districtLine.length > 0 ? districtLine.join(" / ") : null,
  };
}

function toAddressPayload(
  values: AddressModalSubmitValues,
): CreateAddressRequest {
  const payload: CreateAddressRequest = {
    label: values.label,
    departmentId: values.departmentId,
    districtId: values.districtId,
    addressLine: values.addressLine,
    phone: values.phone,
  };

  if (values.city) {
    payload.city = values.city;
  }

  return payload;
}

function AddressCard({
  address,
  isActionDisabled,
  isSettingPrimary,
  onEdit,
  onDelete,
  onSetPrimary,
}: {
  address: CustomerAddress;
  isActionDisabled: boolean;
  isSettingPrimary: boolean;
  onEdit: (address: CustomerAddress) => void;
  onDelete: (address: CustomerAddress) => void;
  onSetPrimary: (address: CustomerAddress) => void;
}) {
  const { city, districtLine } = getAddressLocationLines(address);

  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-md bg-[#F1F0FF] px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:px-5">
      <div className="flex min-w-0 gap-3 sm:gap-4">
        <span className="relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-brand-primary">
          <MapPin
            className="h-5 w-5"
            strokeWidth={1.7}
            aria-hidden="true"
          />

          {address.isDefault ? (
            <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-brand-primary text-brand-on-primary">
              <CheckCircle2
                className="h-3 w-3"
                aria-hidden="true"
              />
            </span>
          ) : null}
        </span>

        <div className="min-w-0 text-sm leading-5 text-[#4A4A4A]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="break-words text-[15px] font-bold text-black">
              {address.label}
            </h2>

            {address.isDefault ? (
              <span className="text-xs font-semibold text-brand-primary">
                Dirección principal
              </span>
            ) : null}
          </div>

          {city ? (
            <p className="mt-1 break-words font-medium text-[#333333]">
              {city}
            </p>
          ) : null}

          {districtLine ? (
            <p className="break-words">{districtLine}</p>
          ) : null}

          <p className="mt-1 break-words text-[#333333]">
            {address.addressLine}
          </p>

          {!address.isDefault ? (
            <button
              type="button"
              onClick={() => onSetPrimary(address)}
              disabled={isActionDisabled}
              aria-label={`Establecer ${address.label} como dirección principal`}
              className="mt-2 inline-flex h-8 w-fit items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-brand-primary/60 bg-white px-2.5 text-[11px] font-semibold text-brand-primary transition hover:bg-brand-primary-soft disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSettingPrimary ? (
                <>
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  Guardando...
                </>
              ) : (
                <>
                  <CheckCircle2
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                  Hacer principal
                </>
              )}
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 self-end sm:self-start">
        <button
          type="button"
          onClick={() => onEdit(address)}
          disabled={isActionDisabled}
          aria-label={`Editar dirección ${address.label}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded text-brand-primary transition hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Pencil
            className="h-4 w-4"
            strokeWidth={1.8}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          onClick={() => onDelete(address)}
          disabled={isActionDisabled}
          aria-label={`Eliminar dirección ${address.label}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded text-red-600 transition hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash2
            className="h-4 w-4"
            strokeWidth={1.8}
            aria-hidden="true"
          />
        </button>
      </div>
    </article>
  );
}

function DeleteAddressConfirmationDialog({
  address,
  isDeleting,
  error,
  onCancel,
  onConfirm,
}: {
  address: CustomerAddress;
  isDeleting: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const message = address.isDefault
    ? "Esta es tu dirección principal. ¿Deseas eliminarla?"
    : "¿Estás seguro de que deseas eliminar esta dirección?";

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#111111]/45 px-4 py-6 backdrop-blur-sm"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isDeleting) {
          onCancel();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-address-title"
        className="w-full max-w-md rounded-2xl border border-[#D9E2EC] bg-white px-5 py-5 shadow-[0_24px_70px_rgba(17,17,17,0.22)] sm:px-6"
        onClick={(event) => event.stopPropagation()}
      >
        <h2
          id="delete-address-title"
          className="text-xl font-extrabold text-[#111111]"
        >
          Eliminar dirección
        </h2>

        <p className="mt-3 text-sm leading-6 text-[#4A4A4A]">
          {message}
        </p>

        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="inline-flex h-11 items-center justify-center rounded-xl border border-[#D9E2EC] bg-white px-4 text-sm font-bold text-[#003791] transition hover:bg-[#EAF3FF] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isDeleting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}

            {isDeleting ? "Eliminando..." : "Eliminar"}
          </button>
        </div>
      </section>
    </div>
  );
}

export default function AddressesPage() {
  const { profile } = useCustomerProfile();
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [addressModalMode, setAddressModalMode] =
    useState<AddressModalMode>("create");
  const [selectedAddress, setSelectedAddress] =
    useState<CustomerAddress | null>(null);
  const [addressModalKey, setAddressModalKey] = useState(0);
  const [submitError, setSubmitError] = useState("");
  const [hasSubmitFailure, setHasSubmitFailure] = useState(false);
  const [addressToDelete, setAddressToDelete] =
    useState<CustomerAddress | null>(null);
  const [deleteSubmitError, setDeleteSubmitError] = useState("");
  const [hasDeleteFailure, setHasDeleteFailure] = useState(false);

  const {
    addresses,
    isLoading,
    error,
    operation,
    operationAddressId,
    isMutating,
    loadAddresses,
    createAddress,
    updateAddress,
    deleteAddress,
    setPrimaryAddress,
  } = useAddresses();

  const hasAddresses = addresses.length > 0;
  const isAddressSaveOperation =
    operation === "create" ||
    (operation === "update" &&
      (!selectedAddress || operationAddressId === selectedAddress.id));
  const isSubmittingAddress = isMutating && isAddressSaveOperation;
  const addressSubmitError =
    isAddressModalOpen && hasSubmitFailure
      ? error?.message ?? submitError
      : submitError;
  const isDeleteOperation =
    operation === "delete" &&
    addressToDelete?.id === operationAddressId;
  const isDeletingAddress = isMutating && isDeleteOperation;
  const isSettingPrimaryOperation = operation === "set-primary";
  const deleteConfirmationError =
    addressToDelete && hasDeleteFailure
      ? error?.message ?? deleteSubmitError
      : deleteSubmitError;
  const pageError =
    error && !addressSubmitError && !deleteConfirmationError
      ? error
      : null;

  const openCreateAddressModal = () => {
    setAddressModalMode("create");
    setSelectedAddress(null);
    setSubmitError("");
    setHasSubmitFailure(false);
    setAddressModalKey((currentKey) => currentKey + 1);
    setIsAddressModalOpen(true);
  };

  const openEditAddressModal = (address: CustomerAddress) => {
    setAddressModalMode("edit");
    setSelectedAddress(address);
    setSubmitError("");
    setHasSubmitFailure(false);
    setAddressModalKey((currentKey) => currentKey + 1);
    setIsAddressModalOpen(true);
  };

  const closeAddressModal = () => {
    if (isSubmittingAddress) {
      return;
    }

    setIsAddressModalOpen(false);
    setSelectedAddress(null);
    setSubmitError("");
    setHasSubmitFailure(false);
  };

  const openDeleteAddressDialog = (address: CustomerAddress) => {
    if (isMutating) {
      return;
    }

    setAddressToDelete(address);
    setDeleteSubmitError("");
    setHasDeleteFailure(false);
  };

  const closeDeleteAddressDialog = () => {
    if (isDeletingAddress) {
      return;
    }

    setAddressToDelete(null);
    setDeleteSubmitError("");
    setHasDeleteFailure(false);
  };

  const handleAddressModalSubmit = async (
    values: AddressModalSubmitValues,
  ) => {
    setSubmitError("");
    setHasSubmitFailure(false);

    const payload = toAddressPayload(values);
    const savedAddress =
      addressModalMode === "edit"
        ? await (async () => {
            if (!selectedAddress) {
              return null;
            }

            const updatePayload: UpdateAddressRequest = payload;

            return updateAddress(selectedAddress.id, updatePayload);
          })()
        : await createAddress(payload);

    if (!savedAddress) {
      setHasSubmitFailure(true);
      setSubmitError(
        selectedAddress
          ? "No pudimos guardar los cambios de la direccion."
          : "No pudimos guardar la direccion.",
      );

      return;
    }

    setIsAddressModalOpen(false);
    setSelectedAddress(null);
    setSubmitError("");
    setHasSubmitFailure(false);
  };

  const handleConfirmDeleteAddress = async () => {
    if (!addressToDelete || isDeletingAddress) {
      return;
    }

    setDeleteSubmitError("");
    setHasDeleteFailure(false);

    const wasDeleted = await deleteAddress(addressToDelete.id);

    if (!wasDeleted) {
      setHasDeleteFailure(true);
      setDeleteSubmitError(
        addressToDelete.isDefault
          ? "No pudimos eliminar la direccion principal."
          : "No pudimos eliminar la direccion.",
      );

      return;
    }

    setAddressToDelete(null);
    setDeleteSubmitError("");
    setHasDeleteFailure(false);
  };

  const handleSetPrimaryAddress = async (address: CustomerAddress) => {
    if (address.isDefault || isMutating) {
      return;
    }

    const primaryAddress = await setPrimaryAddress(address.id);

    if (!primaryAddress) {
      return;
    }
  };

  return (
    <section className="min-h-[calc(100vh-10rem)] text-[#111111]">
      <AccountPageHeader
        title="Direcciones"
        description="Administra las direcciones que utilizas para recibir tus pedidos."
        action={<button
          type="button"
          onClick={openCreateAddressModal}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-sm bg-brand-primary px-4 text-sm font-semibold text-brand-text-claro transition hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nueva Dirección
        </button>}
      />

      <div className="mt-8">
        {pageError ? (
          <div
            role="alert"
            className="mb-5 rounded-lg border border-red-100 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700"
          >
            <p>{pageError.message}</p>

            <button
              type="button"
              onClick={() => void loadAddresses()}
              className="mt-3 text-brand-primary underline-offset-4 hover:underline"
            >
              Intentar nuevamente
            </button>
          </div>
        ) : null}

        {isLoading && !hasAddresses ? (
          <AddressCardSkeleton />
        ) : !hasAddresses && !error ? (
          <div className="rounded-md bg-[#F1F0FF] px-5 py-10 text-center">
            <h2 className="text-lg font-bold text-black">
              Aún no tienes direcciones guardadas.
            </h2>

            <p className="mt-2 text-sm leading-6 text-[#4A4A4A]">
              Cuando agregues una dirección, aparecerá organizada en esta sección.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {addresses.map((address) => (
              <AddressCard
                key={address.id}
                address={address}
                isActionDisabled={isMutating}
                isSettingPrimary={
                  isSettingPrimaryOperation &&
                  operationAddressId === address.id
                }
                onEdit={openEditAddressModal}
                onDelete={openDeleteAddressDialog}
                onSetPrimary={handleSetPrimaryAddress}
              />
            ))}
          </div>
        )}
      </div>

      <AddressModal
        key={addressModalKey}
        open={isAddressModalOpen}
        mode={addressModalMode}
        initialAddress={selectedAddress}
        defaultPhone={profile?.phone}
        isSubmitting={isSubmittingAddress}
        submitError={addressSubmitError}
        onClose={closeAddressModal}
        onSubmit={handleAddressModalSubmit}
      />

      {addressToDelete ? (
        <DeleteAddressConfirmationDialog
          address={addressToDelete}
          isDeleting={isDeletingAddress}
          error={deleteConfirmationError}
          onCancel={closeDeleteAddressDialog}
          onConfirm={handleConfirmDeleteAddress}
        />
      ) : null}
    </section>
  );
}
