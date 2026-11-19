"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import Button from "@/components/ui/Button";
import { notifyErpLogoUpdated } from "@/lib/erp-logo-events";
import { listLogoPlacements, LogoApiError, replaceLogo } from "@/features/contenido/services/logo.service";
import {
  LOGO_PLACEMENTS,
  type LogoFallback,
  type LogoPlacement,
  type LogoPlacementConfig,
} from "@/features/contenido/types/logo.types";
import LogoPlacementCard, {
  type LogoPlacementMetadata,
} from "./LogoPlacementCard";
import LogoStorePreview from "./LogoStorePreview";

type VisibleLogo = {
  imageSrc: string | null;
  metadata: LogoPlacementMetadata;
};

type SavedLogo = VisibleLogo & {
  configured: boolean;
  fallbackFrom: LogoFallback;
};

type LogoDraft = {
  file: File;
  objectUrl: string;
  metadata: LogoPlacementMetadata;
};

type LogoDrafts = Record<LogoPlacement, LogoDraft | null>;
type LogoErrors = Record<LogoPlacement, string | null>;
type DimensionReaders = Record<LogoPlacement, (() => void) | null>;

const CURRENT_LOGO = "/logo.png";
const LOCAL_LOGO_FILE: LogoPlacementMetadata = {
  name: "logo.png",
  size: "",
  dimensions: "158 × 47 px",
};
const MAX_FILE_SIZE = 1_048_576;
const ALLOWED_TYPES = ["image/png", "image/svg+xml"];

const emptyDrafts = (): LogoDrafts => ({ store_header: null, store_footer: null, erp: null });
const emptyErrors = (): LogoErrors => ({ store_header: null, store_footer: null, erp: null });

const readImageDimensions = (
  objectUrl: string,
  onRead: (dimensions: string) => void,
): (() => void) => {
  const image = new window.Image();
  let active = true;

  const finish = (dimensions: string) => {
    if (!active) return;
    active = false;
    image.onload = null;
    image.onerror = null;
    onRead(dimensions);
  };

  image.onload = () => {
    finish(
      image.naturalWidth > 0 && image.naturalHeight > 0
        ? `${image.naturalWidth} × ${image.naturalHeight} px`
        : "Dimensiones no disponibles",
    );
  };
  image.onerror = () => finish("Dimensiones no disponibles");
  image.src = objectUrl;

  return () => {
    active = false;
    image.onload = null;
    image.onerror = null;
    image.removeAttribute("src");
  };
};

const EMPTY_METADATA: LogoPlacementMetadata = { name: null, size: "", dimensions: null };

type ConfigurationError = { status: number | null; message: string };

const describeLogoError = (error: unknown): ConfigurationError => {
  const status = error instanceof LogoApiError ? error.status : null;
  if (status === 401) {
    return { status, message: "Tu sesión ha vencido. Inicia sesión nuevamente y vuelve a intentar." };
  }
  if (status === 403) {
    return { status, message: "Acceso denegado. No tienes permiso para realizar esta operación con los logos." };
  }
  return {
    status,
    message: error instanceof Error ? error.message : "No fue posible cargar la configuración de logos.",
  };
};

const initialSavedLogos = (): Record<LogoPlacement, SavedLogo> => ({
  store_header: { imageSrc: null, metadata: EMPTY_METADATA, configured: false, fallbackFrom: null },
  store_footer: { imageSrc: null, metadata: EMPTY_METADATA, configured: false, fallbackFrom: null },
  erp: { imageSrc: CURRENT_LOGO, metadata: LOCAL_LOGO_FILE, configured: false, fallbackFrom: "local" },
});

const mapSavedLogo = (config: LogoPlacementConfig): SavedLogo => {
  if (config.placement === "erp" && config.fallbackFrom === "local") {
    return { imageSrc: CURRENT_LOGO, metadata: LOCAL_LOGO_FILE, configured: config.configured, fallbackFrom: "local" };
  }
  const image = config.logo?.image;
  return {
    imageSrc: image?.publicUrl || null,
    metadata: {
      name: image?.originalName || null,
      size: "",
      dimensions:
        typeof image?.widthPx === "number" && image.widthPx > 0 &&
        typeof image?.heightPx === "number" && image.heightPx > 0
          ? `${image.widthPx} × ${image.heightPx} px`
          : null,
    },
    configured: config.configured,
    fallbackFrom: config.fallbackFrom,
  };
};

const LOGO_LABELS: Record<LogoPlacement, string> = {
  store_header: "Logo principal",
  store_footer: "Logo para pie de página",
  erp: "Logo del ERP",
};

type ConfigurationLoadMode = "initial" | "refresh" | "after-save";

const batchNotice = (saved: LogoPlacement[], pending: LogoPlacement[]): string | null => {
  if (pending.length === 0) return null;
  const pendingLabels = pending.map((placement) => LOGO_LABELS[placement]).join(", ");
  if (saved.length === 0) {
    return `No se guardó ningún logo. Siguen pendientes: ${pendingLabels}. Revisa los errores de cada tarjeta y vuelve a intentar.`;
  }
  const savedLabels = saved.map((placement) => LOGO_LABELS[placement]).join(", ");
  return `Se guardaron: ${savedLabels}. Siguen pendientes: ${pendingLabels}. El siguiente intento enviará únicamente los archivos pendientes.`;
};
export default function LogoEditorPage() {
  const { user, isAuthenticated } = useAuth();
  const canWrite = isAuthenticated && user?.permissions?.includes("CONTENT_WRITE") === true;
  const [savedLogos, setSavedLogos] = useState<Record<LogoPlacement, SavedLogo>>(initialSavedLogos);
  const draftsRef = useRef<LogoDrafts>(emptyDrafts());
  const dimensionReadersRef = useRef<DimensionReaders>({ store_header: null, store_footer: null, erp: null });
  const mountedRef = useRef(false);
  const savingRef = useRef(false);
  const [drafts, setDrafts] = useState<LogoDrafts>(emptyDrafts);
  const [errors, setErrors] = useState<LogoErrors>(emptyErrors);
  const [notice, setNotice] = useState<string | null>(null);
  const [successCount, setSuccessCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [configurationError, setConfigurationError] = useState<ConfigurationError | null>(null);
  const [reloadError, setReloadError] = useState<ConfigurationError | null>(null);
  const [accessError, setAccessError] = useState<ConfigurationError | null>(null);
  const listRequestRef = useRef<Promise<LogoPlacementConfig[]> | null>(null);
  const loadGenerationRef = useRef(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (successCount === null) return;
    const timeout = window.setTimeout(() => setSuccessCount(null), 6_000);
    return () => window.clearTimeout(timeout);
  }, [successCount]);

  const canEdit = canWrite && hasLoaded && !configurationError && !accessError && !loading && !saving;

  const loadConfiguration = useCallback(async (mode: ConfigurationLoadMode = "initial"): Promise<boolean> => {
    if (savingRef.current && mode !== "after-save") return false;
    const preserveConfirmed = mode !== "initial";
    const generation = ++loadGenerationRef.current;
    setLoading(true);
    setReloadError(null);
    if (!preserveConfirmed) {
      setHasLoaded(false);
      setConfigurationError(null);
    }
    // Strict Mode comparte la petición inicial. Las recargas solo consultan
    // placements y nunca recrean borradores ni vuelven a enviar archivos.
    const request = listRequestRef.current ?? listLogoPlacements();
    listRequestRef.current = request;
    try {
      const placements = await request;
      if (!mountedRef.current || generation !== loadGenerationRef.current) return false;
      const next = initialSavedLogos();
      for (const config of placements) next[config.placement] = mapSavedLogo(config);
      setSavedLogos(next);
      setHasLoaded(true);
      setConfigurationError(null);
      setReloadError(null);
      // Un GET automático exitoso no invalida un 401/403 recibido al cargar
      // archivos. La comprobación explícita del acceso queda en Reintentar consulta.
      if (mode !== "after-save") setAccessError(null);
      return true;
    } catch (error) {
      if (mountedRef.current && generation === loadGenerationRef.current) {
        const failure = describeLogoError(error);
        if (preserveConfirmed) {
          setReloadError(failure);
          if (failure.status === 401 || failure.status === 403) setAccessError(failure);
        } else {
          setConfigurationError(failure);
        }
      }
      return false;
    } finally {
      if (listRequestRef.current === request) listRequestRef.current = null;
      if (mountedRef.current && generation === loadGenerationRef.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const dimensionReaders = dimensionReadersRef.current;
    mountedRef.current = true;
    void loadConfiguration();
    return () => {
      mountedRef.current = false;
      for (const placement of LOGO_PLACEMENTS) {
        dimensionReaders[placement]?.();
        dimensionReaders[placement] = null;
        const draft = draftsRef.current[placement];
        if (draft) URL.revokeObjectURL(draft.objectUrl);
      }
      draftsRef.current = emptyDrafts();
    };
  }, [loadConfiguration]);

  const handleFileChange = (placement: LogoPlacement, file: File) => {
    if (!canEdit || savingRef.current || listRequestRef.current) return;

    const validationError = !ALLOWED_TYPES.includes(file.type)
      ? "Solo se permiten archivos PNG o SVG."
      : file.size === 0
        ? "El archivo está vacío. Selecciona un PNG o SVG con contenido."
        : file.size > MAX_FILE_SIZE
          ? "El logo no puede superar 1 MB (1 048 576 bytes)."
          : null;

    if (validationError) {
      setErrors((current) => ({ ...current, [placement]: validationError }));
      return;
    }

    let objectUrl: string;
    try {
      objectUrl = URL.createObjectURL(file);
    } catch {
      setErrors((current) => ({ ...current, [placement]: "No fue posible preparar la vista previa del archivo." }));
      return;
    }

    const previous = draftsRef.current[placement];
    dimensionReadersRef.current[placement]?.();
    dimensionReadersRef.current[placement] = null;
    const draft: LogoDraft = {
      file,
      objectUrl,
      metadata: {
        name: file.name,
        size: `${file.size.toLocaleString("es-SV")} bytes`,
        dimensions: "Leyendo dimensiones…",
      },
    };
    const next = { ...draftsRef.current, [placement]: draft };
    draftsRef.current = next;
    setDrafts(next);
    setErrors((current) => ({ ...current, [placement]: null }));
    setNotice(null);
    setSuccessCount(null);
    if (previous) URL.revokeObjectURL(previous.objectUrl);

    // Se muestra la URL inmediatamente; la lectura de metadatos no bloquea el borrador.
    dimensionReadersRef.current[placement] = readImageDimensions(objectUrl, (dimensions) => {
      const currentDraft = draftsRef.current[placement];
      if (!mountedRef.current || !currentDraft || currentDraft.objectUrl !== objectUrl) return;
      dimensionReadersRef.current[placement] = null;
      const updated = {
        ...draftsRef.current,
        [placement]: { ...currentDraft, metadata: { ...currentDraft.metadata, dimensions } },
      };
      draftsRef.current = updated;
      setDrafts(updated);
    });
  };

  const discardDraft = (placement: LogoPlacement, expectedUrl: string) => {
    const draft = draftsRef.current[placement];
    if (!draft || draft.objectUrl !== expectedUrl) return;
    const next = { ...draftsRef.current, [placement]: null };
    draftsRef.current = next;
    setDrafts(next);
    dimensionReadersRef.current[placement]?.();
    dimensionReadersRef.current[placement] = null;
    if (draft) URL.revokeObjectURL(draft.objectUrl);
  };

  const handleSave = async () => {
    if (!canEdit || savingRef.current || listRequestRef.current) return;
    const batch = LOGO_PLACEMENTS.flatMap((placement) => {
      const draft = draftsRef.current[placement];
      return draft ? [{ placement, draft }] : [];
    });
    if (batch.length === 0) return;

    // El bloqueo síncrono cubre un segundo clic antes del próximo render.
    savingRef.current = true;
    setSaving(true);
    setSuccessCount(null);
    setNotice(null);
    setErrors((current) => {
      const next = { ...current };
      for (const { placement } of batch) next[placement] = null;
      return next;
    });
    const saved: LogoPlacement[] = [];
    const pending: LogoPlacement[] = [];
    let denied: ConfigurationError | null = null;
    try {
      for (const { placement, draft } of batch) {
        if (!mountedRef.current) return;
        try {
          const logo = await replaceLogo(placement, draft.file);
          if (placement === "erp") notifyErpLogoUpdated(logo.image?.publicUrl || null);
          if (!mountedRef.current) return;
          setSavedLogos((current) => ({
            ...current,
            [placement]: mapSavedLogo({ placement, configured: true, fallbackFrom: null, logo }),
          }));
          // Las dimensiones pueden cambiar durante la carga; la URL identifica
          // el archivo enviado sin confundirlo con otro borrador de esa tarjeta.
          discardDraft(placement, draft.objectUrl);
          setErrors((current) => ({ ...current, [placement]: null }));
          saved.push(placement);
        } catch (error) {
          if (!mountedRef.current) return;
          const failure = describeLogoError(error);
          setErrors((current) => ({ ...current, [placement]: failure.message }));
          pending.push(placement);
          if (failure.status === 401 || failure.status === 403) {
            if (!denied || failure.status === 401) denied = failure;
          }
        }
      }
      if (!mountedRef.current) return;
      if (denied) setAccessError(denied);
      setNotice(batchNotice(saved, pending));
      // Una única consulta al finalizar, incluso si alguna carga falló. Sus
      // errores son independientes de los PATCH ya confirmados.
      await loadConfiguration("after-save");
      if (mountedRef.current) setSuccessCount(pending.length === 0 ? saved.length : null);
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };
  const handleCancel = () => {
    if (savingRef.current || listRequestRef.current) return;
    const discarded = draftsRef.current;
    const cleared = emptyDrafts();
    draftsRef.current = cleared;
    setDrafts(cleared);
    for (const placement of LOGO_PLACEMENTS) {
      dimensionReadersRef.current[placement]?.();
      dimensionReadersRef.current[placement] = null;
      const draft = discarded[placement];
      if (draft) URL.revokeObjectURL(draft.objectUrl);
    }
    setErrors(emptyErrors());
    setNotice(null);
    setSuccessCount(null);
  };

  const visibleLogo = (placement: LogoPlacement): VisibleLogo => {
    const draft = drafts[placement];
    if (draft) return { imageSrc: draft.objectUrl, metadata: draft.metadata };
    if (placement === "store_footer" && !savedLogos.store_footer.configured && savedLogos.store_footer.fallbackFrom === "store_header") return visibleLogo("store_header");
    return savedLogos[placement];
  };

  const headerLogo = visibleLogo("store_header");
  const footerLogo = visibleLogo("store_footer");
  const erpLogo = visibleLogo("erp");
  const hasDrafts = LOGO_PLACEMENTS.some((placement) => drafts[placement] !== null);

  return (
    <main className="mx-auto w-full max-w-6xl">
      <header className="border-b border-[#B7BBC4] pb-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <h1 className="erp-page-title">Logo de la tienda</h1>
            <p className="erp-page-description">
              Personaliza el logotipo que se mostrará en la tienda y en el ERP.
            </p>
          </div>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row xl:shrink-0">
            <Button
              onClick={handleCancel}
              disabled={loading || saving}
              className="border border-brand-primary bg-white! text-brand-text-oscuro! hover:bg-brand-secondary! disabled:opacity-50"
            >
              Cancelar
            </Button>
            <Button
              onClick={handleSave}
              disabled={!hasDrafts || !canEdit}
              loading={saving}
              className="bg-brand-primary text-brand-text-claro hover:bg-brand-primary-hover disabled:opacity-50"
            >
              {saving ? "Guardando..." : "Guardar cambios"}
            </Button>
          </div>
        </div>
      </header>

      {loading && (
        <p role="status" className="mt-5 text-sm text-[#667085]">
          {hasLoaded ? "Actualizando configuración de logos…" : "Cargando configuración de logos…"}
        </p>
      )}
      {configurationError && (
        <div role="alert" className="mt-5 rounded-lg border border-[#F0B4B4] bg-[#FFF1F1] px-4 py-3 text-sm text-[#B42318]">
          <p>{configurationError.message}</p>
          <Button
            onClick={() => void loadConfiguration()}
            disabled={loading || saving}
            className="mt-3 bg-brand-primary text-brand-text-claro hover:bg-brand-primary-hover"
          >
            Reintentar
          </Button>
        </div>
      )}
      {reloadError && (
        <div role="alert" className="mt-5 rounded-lg border border-[#F0B4B4] bg-[#FFF1F1] px-4 py-3 text-sm text-[#B42318]">
          <p>No se pudo actualizar la configuración. Se conservan los logos ya confirmados. {reloadError.message}</p>
          <Button
            onClick={() => void loadConfiguration("refresh")}
            disabled={loading || saving}
            className="mt-3 bg-brand-primary text-brand-text-claro hover:bg-brand-primary-hover"
          >
            Reintentar consulta
          </Button>
        </div>
      )}
      {accessError && !reloadError && !configurationError && (
        <div role="alert" className="mt-5 rounded-lg border border-[#F0B4B4] bg-[#FFF1F1] px-4 py-3 text-sm text-[#B42318]">
          <p>{accessError.message} Los archivos que no se guardaron siguen pendientes.</p>
          <Button
            onClick={() => void loadConfiguration("refresh")}
            disabled={loading || saving}
            className="mt-3 bg-brand-primary text-brand-text-claro hover:bg-brand-primary-hover"
          >
            Reintentar consulta
          </Button>
        </div>
      )}
      {hasLoaded && !canWrite && (
        <p role="status" className="mt-5 text-sm text-[#667085]">
          Puedes consultar los logos. No tienes permiso para modificarlos.
        </p>
      )}
      {notice && (
        <div role="status" className="mt-5 rounded-lg border border-brand-primary/30 bg-brand-secondary px-4 py-3 text-sm text-brand-text-oscuro">
          {notice}
        </div>
      )}

      <div className="mt-5 sm:mt-6">
        <LogoStorePreview
          headerLogo={headerLogo.imageSrc}
          footerLogo={footerLogo.imageSrc}
          footerIsLocalLogo={footerLogo.imageSrc === CURRENT_LOGO}
        />
      </div>

      <section aria-labelledby="store-logos-title" className="mt-7 sm:mt-8">
        <h2 id="store-logos-title" className="text-xl font-medium text-[#4A4A4A] sm:text-2xl">
          Logos del ecommerce
        </h2>
        <div className="mt-5 space-y-5">
          <LogoPlacementCard
            placement="store_header"
            title="Logo principal"
            description="Conserva los colores de la marca."
            imageSrc={headerLogo.imageSrc}
            metadata={headerLogo.metadata}
            fileState={loading ? "loading" : drafts.store_header ? "pending" : "saved"}
            onFileChange={(file) => handleFileChange("store_header", file)}
            error={errors.store_header}
            sourceDescription={!drafts.store_header && hasLoaded ? (savedLogos.store_header.configured ? "Logo propio configurado." : "Sin logo configurado.") : undefined}
            disabled={!canEdit}
          />
          <LogoPlacementCard
            placement="store_footer"
            title="Logo para pie de página"
            description="Usa una versión en blanco o negro que contraste con el fondo del pie de página."
            imageSrc={footerLogo.imageSrc}
            metadata={footerLogo.metadata}
            fileState={loading ? "loading" : drafts.store_footer ? "pending" : "saved"}
            onFileChange={(file) => handleFileChange("store_footer", file)}
            error={errors.store_footer}
            sourceDescription={!drafts.store_footer && hasLoaded
              ? (!savedLogos.store_footer.configured && savedLogos.store_footer.fallbackFrom === "store_header"
                ? "Usa el logo principal como respaldo."
                : savedLogos.store_footer.configured ? "Logo propio configurado." : "Sin logo configurado.")
              : undefined}
            isLocalLogo={footerLogo.imageSrc === CURRENT_LOGO}
            disabled={!canEdit}
          />
        </div>
      </section>

      <section aria-labelledby="erp-logo-title" className="mt-8 sm:mt-10">
        <h2 id="erp-logo-title" className="text-xl font-medium text-[#4A4A4A] sm:text-2xl">
          Logo del ERP
        </h2>
        <div className="mt-5">
          <LogoPlacementCard
            placement="erp"
            title="Logo del ERP"
            description="Lo ven solo los usuarios internos."
            imageSrc={erpLogo.imageSrc}
            metadata={erpLogo.metadata}
            fileState={loading ? "loading" : drafts.erp ? "pending" : "saved"}
            onFileChange={(file) => handleFileChange("erp", file)}
            error={errors.erp}
            sourceDescription={!drafts.erp && hasLoaded
              ? (savedLogos.erp.fallbackFrom === "local"
                ? "Usa el logo local del ERP como respaldo."
                : savedLogos.erp.configured ? "Logo propio configurado." : "Sin logo configurado.")
              : undefined}
            isLocalLogo={erpLogo.imageSrc === CURRENT_LOGO}
            disabled={!canEdit}
          />
        </div>
      </section>

      {successCount !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/25 p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="success-title"
          aria-describedby="success-description"
        >
          <div className="max-h-full w-full max-w-[40rem] overflow-y-auto rounded-2xl bg-white px-6 py-7 text-center shadow-xl sm:px-10 sm:py-8">
            <div aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#55B559] text-white sm:h-15 sm:w-15">
              <svg className="h-8 w-8" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="m7 16 6 6L25 10" />
              </svg>
            </div>
            <h2 id="success-title" className="mt-5 text-xl font-bold leading-tight text-[#55B559] sm:text-2xl">
              {successCount === 1 ? "¡Logo actualizado!" : "¡Logos actualizados!"}
            </h2>
            <p id="success-description" className="mt-3 text-sm leading-relaxed text-[#4A4A4A] sm:text-base">
              {successCount === 1 ? "El logo se guardó correctamente." : "Los logos se guardaron correctamente."}
            </p>
            <button
              type="button"
              onClick={() => setSuccessCount(null)}
              className="mt-6 h-12 w-full max-w-52 rounded-lg bg-[#55B559] px-6 font-semibold text-white transition-colors hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#55B559]"
            >
              Aceptar
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
