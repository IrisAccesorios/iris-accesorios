"use client";
import { useDebouncedCallback } from "@/hooks/useDebouncedCallback";
import ModuleHeader from "@/components/ui/ModuleHeader";

import { Inbox, Pencil, Trash2 } from "lucide-react";
import EmptyState from "@/components/ui/EmptyState";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { PurchaseResponse, PurchasesPaginationMetadata } from "../types/purchases.types";
import { deletePurchase, getPurchases } from "../services/purchases.service";
import { DeletePurchaseConfirmModal, DeletePurchaseSuccessModal, InvoiceThumbnail, Pagination, SearchBar, Table, type TableColumn } from "./index";

const PAGE_SIZE = 4;
const formatMoney = (value: number) => value.toLocaleString("es-SV", { style: "currency", currency: "USD" });

export interface ComprasListViewProps { showEmptyState?: boolean }

export default function ComprasListView({ showEmptyState = false }: ComprasListViewProps) {
  const router = useRouter();
  const [rows, setRows] = useState<PurchaseResponse[]>([]);
  const [meta, setMeta] = useState<PurchasesPaginationMetadata>({ total: 0, page: 1, limit: PAGE_SIZE, totalPages: 0 });
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [selected, setSelected] = useState<PurchaseResponse | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [deleteTrigger, setDeleteTrigger] = useState<HTMLButtonElement | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError("");
    try { const result = await getPurchases({ search: debouncedSearch, page, limit: PAGE_SIZE }, signal); setRows(result.data); setMeta(result.meta); }
    catch (caught) { if (!(caught instanceof DOMException && caught.name === "AbortError")) setError(caught instanceof Error ? caught.message : "No se pudieron cargar las compras."); }
    finally { setLoading(false); }
  }, [debouncedSearch, page]);

  const debounce = useDebouncedCallback();

  useEffect(() => {
    return debounce(() => {
      if (search === debouncedSearch) return;

      setLoading(true);
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
  }, [debouncedSearch, search, debounce]);
  useEffect(() => {
    if (!deleteError) return;
    const timeout = setTimeout(() => setDeleteError(""), 10_000);
    return () => clearTimeout(timeout);
  }, [deleteError]);
  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      // Mantiene la carga dentro de una tarea asíncrona y evita una actualización
      // de estado síncrona durante la ejecución del efecto.
      await Promise.resolve();
      await load(controller.signal);
    })();

    return () => controller.abort();
  }, [load]);

  const columns = useMemo<readonly TableColumn<PurchaseResponse>[]>(() => [
    { id: "id", header: "ID", className: "w-[11%]", render: (row) => row.reference },
    { id: "date", header: "Fecha", className: "w-[12%]", render: (row) => row.purchaseDate },
    { id: "supplier", header: "Proveedor", className: "w-[17%]", render: (row) => <span title={row.supplier.name}>{row.supplier.name}</span> },
    { id: "product", header: "Producto", className: "w-[17%]", render: (row) => <span title={row.productName}>{row.productName}</span> },
    { id: "total", header: "Total", className: "w-[10%]", align: "center", render: (row) => formatMoney(row.totalAmount) },
    { id: "stock", header: "Stock ingresado", className: "w-[10%]", align: "center", render: (row) => row.totalQuantity },
    { id: "invoice", header: "Factura", className: "w-[12%]", align: "center", render: (row) => row.invoiceUrl ? <InvoiceThumbnail src={row.invoiceUrl} alt={`Factura ${row.reference}`} fileType={row.invoiceUrl.toLowerCase().includes(".pdf") ? "pdf" : "image"} className="mx-auto" /> : <span className="text-gray-500">Sin factura</span> },
    { id: "actions", header: "Acciones", className: "w-[11%]", align: "center", render: (row) => <div className="flex items-center justify-center gap-3"><button type="button" aria-label={`Editar compra ${row.reference}`} onClick={() => router.push(`/compras/${row.id}/editar`)} className="rounded p-1 text-black transition hover:bg-gray-100"><Pencil aria-hidden="true" size={20} /></button><button type="button" aria-label={`Eliminar compra ${row.reference}`} onClick={(event) => { setDeleteTrigger(event.currentTarget); setSelected(row); setConfirmOpen(true); }} className="rounded p-1 text-red-600 transition hover:bg-red-50"><Trash2 aria-hidden="true" size={20} /></button></div> },
  ], [router]);

  const confirmDelete = async () => {
    if (!selected) return;
    setDeleteError("");
    try {
      await deletePurchase(selected.id);
      setConfirmOpen(false);
      setSelected(null);
      setSuccessOpen(true);
      await load();
    } catch {
      setConfirmOpen(false);
      setSelected(null);
      setDeleteError("Lo sentimos, esta compra no puede ser eliminada.");
    }
  };
  const showPurchasesTable =
    !showEmptyState &&
    (loading ||
      rows.length > 0 ||
      search.trim().length > 0 ||
      debouncedSearch.trim().length > 0);

  return <div className="w-full min-w-0 text-black">
    <ModuleHeader title="Compras" description="Gestiona y visualiza la información de tus compras a proveedores." />

    {error && <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 p-3 text-red-700">{error}</p>}
    {deleteError && <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 p-3 text-red-700">{deleteError}</p>}

    {showPurchasesTable ? <section className="mt-4 flex min-h-[445px] flex-col overflow-hidden rounded-lg border border-[#878A92] bg-white">
      <div className="flex flex-wrap items-center gap-4 px-4 py-6"><button type="button" onClick={() => router.push("/compras/nueva")} className="h-10 rounded bg-brand-primary px-5 font-semibold text-white">Agregar compra</button><SearchBar value={search} placeholder="Buscar proveedor o producto" onChange={setSearch} className="!h-10 w-full sm:w-[280px]" /></div>
      {loading ? <p role="status" className="p-8 text-center">Cargando compras...</p> : <Table columns={columns} data={rows} getRowKey={(row) => row.id} emptyMessage="No se encontraron compras." />}
      <div className="mt-auto flex justify-end px-5 py-5"><Pagination currentPage={meta.page} totalPages={meta.totalPages} onPageChange={setPage} /></div>
    </section>
     : <section className="mt-6 rounded-lg border border-[#878A92] bg-white p-5">
       <div className="flex flex-wrap items-center gap-4">
         <button type="button" onClick={() => router.push("/compras/nueva")} className="h-[42px] rounded-md bg-brand-primary px-6 text-sm font-medium text-brand-text-claro transition-colors hover:bg-brand-primary-hover">Agregar compra</button>
         <SearchBar value={search} placeholder="Buscar compras" onChange={setSearch} className="w-full sm:w-[320px]" />
       </div>
       <EmptyState image={<Inbox size={96} strokeWidth={1.5} className="text-brand-primary" aria-hidden="true" />} title="No hay compras aún" description="Cuando agregues una compra, aparecerá aquí." helperText="Puedes agregar tu primera compra para comenzar." buttonText="Agregar compra" onButtonClick={() => router.push("/compras/nueva")} />
     </section>}
    <DeletePurchaseConfirmModal open={confirmOpen} reference={selected?.reference ?? ""} returnFocusTo={deleteTrigger} onCancel={() => { setConfirmOpen(false); setSelected(null); }} onConfirm={() => void confirmDelete()} />
    <DeletePurchaseSuccessModal open={successOpen} onClose={() => { setSuccessOpen(false); setDeleteTrigger(null); }} />
  </div>;
}
