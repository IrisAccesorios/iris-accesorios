"use client";

import { useDebouncedCallback } from "@/hooks/useDebouncedCallback";
import ModuleHeader from "@/components/ui/ModuleHeader";
import { useProveedores } from "@/features/proveedores/hooks/useProveedores";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import NoSearchResults from "@/components/ui/NoSearchResults";
import LoadingState from "@/components/ui/LoadingState";
import { Modal } from "@/components/ui/Modal";
import ModalSuccess from "@/components/ui/ModalSuccess";
import Input from "@/components/ui/Input";
import { useForm, type FieldErrors, type UseFormRegister, type UseFormSetError, type UseFormWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useCreateProveedor } from "@/features/proveedores/hooks/useCreateProveedor";
import { useUpdateProveedor } from "@/features/proveedores/hooks/useUpdateProveedor";
import { Inbox, Pencil, Trash2, TriangleAlert } from "lucide-react";
import { useDeleteProveedor } from "@/features/proveedores/hooks/useDeleteProveedor";
import type { Proveedor } from "@/features/proveedores/types/proveedor.types";
import { supplierSchema, TAXPAYER_TYPES, type SupplierForm } from "@/features/proveedores/schemas/supplierSchema";
import Image from "next/image";
import ErrorIcon from "@/assets/images/adver.png";
import SearchEmptyIcon from "@/assets/images/lupa.png";
import { useEffect, useState } from "react";
import { SearchBar } from "@/components/ui/SearchBar";
import { Table } from "@/components/ui/Table";
import type { TableAction, TableColumn } from "@/components/ui/Table/Table.types";
import { Pagination } from "@/components/ui/Pagination";

const emptyForm: SupplierForm = {
  companyName: "", contactName: "", phone: "", email: "", address: "",
  nrc: "", taxpayerType: "", nit: "", economicActivity: "",
};

function providerToForm(provider: Proveedor): SupplierForm {
  return {
    companyName: provider.provider ?? "",
    contactName: provider.contactName ?? "",
    phone: provider.phone ?? "",
    email: provider.email ?? "",
    address: provider.address ?? "",
    nrc: provider.nrc ?? "",
    taxpayerType: provider.taxpayerType ?? "",
    nit: provider.nit ?? "",
    economicActivity: provider.economicActivity ?? "",
  };
}

function fieldForMessage(message: string): keyof SupplierForm {
  const value = message.toLowerCase();
  if (value.includes("phone") || value.includes("teléfono") || value.includes("telefono")) return "phone";
  if (value.includes("email") || value.includes("correo")) return "email";
  if (value.includes("nrc")) return "nrc";
  if (value.includes("nit")) return "nit";
  if (value.includes("taxpayer") || value.includes("contribuyente")) return "taxpayerType";
  if (value.includes("address") || value.includes("dirección") || value.includes("direccion")) return "address";
  if (value.includes("contact")) return "contactName";
  return "companyName";
}

type SupplierFieldsProps = {
  register: UseFormRegister<SupplierForm>;
  errors: FieldErrors<SupplierForm>;
  watch: UseFormWatch<SupplierForm>;
};

function SupplierFields({ register, errors, watch }: SupplierFieldsProps) {
  const address = watch("address") ?? "";
  return (
    <div className="flex max-w-[620px] flex-col gap-6">
      <h3 className="border-b border-slate-200 pb-2 text-base font-semibold text-brand-text-oscuro">Datos generales</h3>
      <Input label="Nombre de empresa" required error={Boolean(errors.companyName)} errorMessage={errors.companyName?.message} {...register("companyName")} />
      <Input label="Contacto" error={Boolean(errors.contactName)} errorMessage={errors.contactName?.message} {...register("contactName")} />
      <Input label="Teléfono" inputMode="tel" autoComplete="tel-national" placeholder="Ej. 7594-3334" error={Boolean(errors.phone)} errorMessage={errors.phone?.message} {...register("phone")} />
      <Input label="Correo" type="email" autoComplete="email" error={Boolean(errors.email)} errorMessage={errors.email?.message} {...register("email")} />
      <div>
        <label htmlFor="supplier-address" className="mb-2 block text-sm font-medium text-brand-text-oscuro">Dirección</label>
        <textarea id="supplier-address" maxLength={100} rows={3} {...register("address")} className="w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-sm outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary" />
        <div className="mt-1 flex justify-between text-xs text-slate-500"><span>{errors.address?.message}</span><span>{address.length}/100</span></div>
      </div>

      <h3 className="border-b border-slate-200 pb-2 pt-3 text-base font-semibold text-brand-text-oscuro">Información fiscal (opcional)</h3>
      <Input label="NRC" placeholder="Ej. 123456-7" error={Boolean(errors.nrc)} errorMessage={errors.nrc?.message} {...register("nrc")} />
      <div>
        <label htmlFor="supplier-taxpayer-type" className="mb-2 block text-sm font-medium text-brand-text-oscuro">Tipo de contribuyente</label>
        <select id="supplier-taxpayer-type" {...register("taxpayerType")} className="h-11 w-full rounded-md border border-slate-400 bg-white px-3 text-sm outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary">
          <option value="">Selecciona una opción</option>
          {TAXPAYER_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        {errors.taxpayerType?.message && <p className="mt-1 text-xs text-red-600">{errors.taxpayerType.message}</p>}
      </div>
      <Input label="NIT" placeholder="Ej. 0614-290290-101-2" error={Boolean(errors.nit)} errorMessage={errors.nit?.message} {...register("nit")} />
      <Input label="Actividad económica" error={Boolean(errors.economicActivity)} errorMessage={errors.economicActivity?.message} {...register("economicActivity")} />
    </div>
  );
}

export default function ProveedorPage() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [openModal, setOpenModal] = useState(false);
  const [openSuccess, setOpenSuccess] = useState(false);
  const [openEditModal, setOpenEditModal] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<Proveedor | null>(null);
  const [originalEdit, setOriginalEdit] = useState<SupplierForm | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [openDeleteModal, setOpenDeleteModal] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const createForm = useForm<SupplierForm>({ resolver: zodResolver(supplierSchema), mode: "onChange", defaultValues: emptyForm });
  const editForm = useForm<SupplierForm>({ resolver: zodResolver(supplierSchema), mode: "onChange", defaultValues: emptyForm });
  const { create, loading: creatingProvider } = useCreateProveedor();
  const { update, loading: updatingProvider } = useUpdateProveedor();
  const { remove, loading: deletingProvider } = useDeleteProveedor();
  const { providers, pagination, loading, error, isEmpty, isNoResults, refresh } = useProveedores(debouncedSearch, currentPage, 10);
  const debounce = useDebouncedCallback();

  useEffect(() => debounce(() => { setDebouncedSearch(search); setCurrentPage(1); }, 500), [search, debounce]);

  const reportError = (errorValue: unknown, setFormError: UseFormSetError<SupplierForm>, setGlobalError: (value: string | null) => void) => {
    const message = errorValue instanceof Error ? errorValue.message : "No se pudo guardar el proveedor.";
    setGlobalError(message);
    setFormError(fieldForMessage(message), { type: "server", message });
  };

  const handleEdit = (provider: Proveedor) => {
    const form = providerToForm(provider);
    setSelectedProvider(provider);
    setOriginalEdit(form);
    editForm.reset(form);
    setEditError(null);
    setOpenEditModal(true);
  };

  const columns: TableColumn<Proveedor>[] = [
    { key: "provider", header: "Proveedor", accessor: (provider) => provider.provider },
    { key: "phone", header: "Teléfono", accessor: (provider) => provider.phone ?? "Sin teléfono" },
  ];
  const actions: TableAction<Proveedor>[] = [
    { icon: Pencil, label: "Editar proveedor", onClick: handleEdit, className: "text-black transition-colors hover:text-brand-primary" },
    { icon: Trash2, label: "Eliminar proveedor", onClick: (provider) => { setSelectedProvider(provider); setOpenDeleteModal(true); }, className: "text-[#FF3B30] hover:text-red-700" },
  ];

  return (
    <main>
      <ModuleHeader title="Proveedores" description="Gestiona y visualiza la información de tus proveedores." />
      <div className="mt-6 rounded-lg border border-gray-400 bg-white p-5">
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center">
          <button onClick={() => { createForm.reset(emptyForm); setCreateError(null); setOpenModal(true); }} className="h-[42px] rounded-md bg-brand-primary px-6 text-sm font-medium text-white hover:bg-brand-primary-hover">Agregar proveedor</button>
          <SearchBar value={search} onChange={setSearch} />
        </div>
        {search !== debouncedSearch || loading ? <LoadingState /> : error ? <ErrorState image={<Image src={ErrorIcon} alt="Error" width={120} height={120} />} title="No se pudieron cargar los proveedores" description="Ocurrió un error al intentar cargar la información." buttonText="Reintentar" onRetry={() => void refresh()} /> : isEmpty ? <EmptyState image={<Inbox size={96} strokeWidth={1.5} className="text-brand-primary" />} title="No hay proveedores aún" description="Cuando agregues algún proveedor, aparecerá aquí." helperText="Puedes agregar tu primer proveedor para comenzar." buttonText="Agregar proveedor" onButtonClick={() => setOpenModal(true)} /> : isNoResults ? <NoSearchResults image={<Image src={SearchEmptyIcon} alt="Sin resultados" width={320} height={320} />} title="No encontramos resultados" description="No encontramos resultados para la búsqueda realizada." buttonText="Limpiar búsqueda" onButtonClick={() => { setSearch(""); setCurrentPage(1); }} /> : <><Table columns={columns} data={providers} rowKey={(provider) => provider.id} actions={actions} /><div className="mt-6"><Pagination currentPage={currentPage} totalPages={pagination.totalPages} onPageChange={setCurrentPage} /></div></>}
      </div>

      <Modal isOpen={openModal} title="Agregar proveedor" onClose={() => setOpenModal(false)} size="xl" headerDivider={false}>
        <form onSubmit={createForm.handleSubmit(async (data) => { setCreateError(null); try { const response = await create(data); if (response.status === 201) { await refresh(); setSuccessMessage("¡Proveedor agregado con éxito!"); createForm.reset(emptyForm); setOpenModal(false); setOpenSuccess(true); } } catch (errorValue) { reportError(errorValue, createForm.setError, setCreateError); } })} className="flex flex-col">
          <p className="mb-8 text-[18px] text-gray-600">Registra un nuevo proveedor para gestionar tus productos.</p>
          <SupplierFields register={createForm.register} errors={createForm.formState.errors} watch={createForm.watch} />
          {createError && <p role="alert" className="mt-4 text-sm text-red-600">{createError}</p>}
          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-8"><button type="button" onClick={() => setOpenModal(false)} className="h-12 w-full rounded-md border border-brand-primary px-6 text-brand-primary sm:w-[206px]">Cancelar</button><button type="submit" disabled={creatingProvider || !createForm.formState.isValid} className="h-12 w-full rounded-md bg-brand-primary px-6 py-2 text-white disabled:cursor-not-allowed disabled:bg-gray-400 sm:w-[266px]">{creatingProvider ? "Guardando..." : "Guardar proveedor"}</button></div>
        </form>
      </Modal>

      <ModalSuccess isOpen={openSuccess} message={successMessage} onAccept={() => setOpenSuccess(false)} />

      <Modal isOpen={openEditModal} title="Editar proveedor" onClose={() => setOpenEditModal(false)} size="xl" headerDivider={false}>
        <form onSubmit={editForm.handleSubmit(async (data) => { if (!selectedProvider || !originalEdit) return; setEditError(null); try { const response = await update(selectedProvider.id, data, originalEdit); if (response.status === 200) { await refresh(); setSuccessMessage("¡Información actualizada correctamente!"); setOpenEditModal(false); setOpenSuccess(true); } } catch (errorValue) { reportError(errorValue, editForm.setError, setEditError); } })} className="flex flex-col">
          <SupplierFields register={editForm.register} errors={editForm.formState.errors} watch={editForm.watch} />
          {editError && <p role="alert" className="mt-4 text-sm text-red-600">{editError}</p>}
          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-4"><button type="button" onClick={() => setOpenEditModal(false)} className="min-w-[120px] rounded-md border border-brand-primary px-6 py-2 text-brand-primary">Cancelar</button><button type="submit" disabled={updatingProvider || !editForm.formState.isValid} className="min-w-[180px] rounded-md bg-brand-primary px-6 py-2 text-white disabled:cursor-not-allowed disabled:bg-gray-400">{updatingProvider ? "Guardando..." : "Guardar proveedor"}</button></div>
        </form>
      </Modal>

      <Modal isOpen={openDeleteModal} title="Confirmar eliminación" onClose={() => setOpenDeleteModal(false)} size="md" headerDivider={false}>
        <div className="flex flex-col items-center px-2 pb-2 pt-1 text-center"><div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-red-50"><TriangleAlert size={32} className="text-red-600" /></div><h3 className="mb-2 text-xl font-semibold">Eliminar proveedor</h3><p className="mb-6 max-w-[320px] text-sm text-slate-500">¿Estás seguro de que deseas eliminar este proveedor?</p><div className="grid w-full grid-cols-2 gap-3"><button type="button" onClick={() => setOpenDeleteModal(false)} className="min-h-11 rounded-lg border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-600">Cancelar</button><button type="button" disabled={deletingProvider} onClick={async () => { if (!selectedProvider) return; const response = await remove(selectedProvider.id); if (response.status === 204) { await refresh(); setOpenDeleteModal(false); setSuccessMessage("¡Proveedor eliminado correctamente!"); setOpenSuccess(true); } }} className="min-h-11 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{deletingProvider ? "Eliminando..." : "Eliminar"}</button></div></div>
      </Modal>
    </main>
  );
}
