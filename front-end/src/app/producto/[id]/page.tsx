import ProductCard from "@/components/products/ProductCard";
import ProductGallery from "@/components/products/ProductGallery";
import ProductOptions from "@/components/products/ProductOptions";
import Breadcrumbs from "@/components/ui/Breadcrumbs";
import { API_BASE_URL } from "@/config/api";
import type { Product, ProductImage, ProductVariant } from "@/types/products/product.types";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";

const API = API_BASE_URL;

// Formateador de moneda (USD) para mostrar precios con $ y decimales
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

// Tipo que representa los 3 posibles resultados de cargar el producto:
// éxito (con producto y relacionados), no encontrado, o error genérico
type Result =
  | { status: "success"; product: Product; related: Product[] }
  | { status: "not-found" }
  | { status: "error" };

// Función utilitaria: dado un payload de respuesta (que puede venir en
// distintos formatos: {success,data}, array directo, {data:{items}}, etc.)
// intenta "desenvolver" y devolver siempre un array de Product[]
function extractProducts(payload: unknown): Product[] {
  // Caso 1: payload tipo { success: true, data: ... } -> recursión sobre data
  if (payload && typeof payload === "object" && "success" in payload && (payload as { success?: unknown }).success === true && "data" in payload) {
    return extractProducts((payload as { data?: unknown }).data);
  }
  // Caso 2: payload ya es un array -> se devuelve tal cual
  if (Array.isArray(payload)) return payload as Product[];
  // Caso 3: payload no es objeto válido o no tiene "data" -> array vacío
  if (!payload || typeof payload !== "object" || !("data" in payload)) return [];
  const data = (payload as { data?: unknown }).data;
  // Caso 4: data es un array -> se devuelve
  if (Array.isArray(data)) return data as Product[];
  // Caso 5: data es { items: [...] } -> se devuelve items
  if (data && typeof data === "object" && "items" in data && Array.isArray((data as { items?: unknown }).items)) return (data as { items: Product[] }).items;
  // Caso por defecto: nada coincide -> array vacío
  return [];
}

// Función principal que obtiene los datos del producto (detalle + relacionados)
// Recibe el id del producto y devuelve un objeto Result
async function getData(id: string): Promise<Result> {
  try {
    // 1) Petición al endpoint de detalle del producto
    const detailResponse = await fetch(`${API}/ecommerce/products/${encodeURIComponent(id)}`, { cache: "no-store" });

    // Si el backend responde 404 -> producto no encontrado
    if (detailResponse.status === 404) return { status: "not-found" };
    // Cualquier otro error HTTP -> estado de error
    if (!detailResponse.ok) return { status: "error" };

    const rawDetail = await detailResponse.json() as unknown;
    let detail: unknown = rawDetail;

    // Desenvuelve el formato { success: true, data: {...} } si aplica
    if (detail && typeof detail === "object" && "success" in detail && (detail as { success?: unknown }).success === true && "data" in detail) {
      detail = (detail as { data?: unknown }).data;
    }
    // Desenvuelve un segundo nivel de anidación { data: {...} } si el objeto
    // actual no parece ya ser el producto (no tiene "id")
    if (detail && typeof detail === "object" && !Array.isArray(detail) && !("id" in detail) && "data" in detail) {
      detail = (detail as { data?: unknown }).data;
    }

    // Si después de desenvolver no hay un objeto con "id" -> no encontrado
    if (!detail || typeof detail !== "object" || !("id" in detail)) return { status: "not-found" };

    const product = detail as Product;
    let related: Product[] = [];

    // 2) Intenta traer productos relacionados desde un endpoint específico
    try {
      const relatedResponse = await fetch(`${API}/ecommerce/products/${encodeURIComponent(id)}/related?limit=4`, { cache: "no-store" });
      if (relatedResponse.ok) related = extractProducts(await relatedResponse.json());
    } catch {}
    // (si falla, "related" queda como array vacío y se sigue sin romper)

    // 3) Fallback: si no hubo relacionados, busca productos de la misma
    // categoría usando el endpoint general de productos, ordenados por fecha
    if (related.length === 0) {
      const rawProduct = product as unknown as { inventory?: { categoryId?: number; category?: { id?: number } } };
      const categoryId = rawProduct.inventory?.categoryId ?? rawProduct.inventory?.category?.id;
      const query = new URLSearchParams({ page: "1", limit: "5", sortBy: "createdAt", order: "DESC" });
      if (categoryId) query.set("categoryId", String(categoryId));
      try {
        const fallbackResponse = await fetch(`${API}/products?${query.toString()}`, { cache: "no-store" });
        if (fallbackResponse.ok) related = extractProducts(await fallbackResponse.json());
      } catch {}
    }

    // Devuelve el producto y los relacionados, excluyendo el producto actual
    // de la lista de relacionados y limitando a 4 resultados
    return { status: "success", product, related: related.filter(item => String(item.id) !== String(product.id)).slice(0, 4) };
  } catch {
    // Cualquier error no controlado (ej. fetch falla por completo) -> error
    return { status: "error" };
  }
}

// Componente de página (Server Component de Next.js) para la ruta de
// detalle de producto. Recibe "params" como Promise (patrón de Next 15)
export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getData(id); // Carga los datos en el servidor

  // --- Estado de error / no encontrado ---
  // Si no fue éxito, muestra una pantalla simple con mensaje y botón de volver
  if (result.status !== "success")
    return (
      <section className="mx-auto flex min-h-[55vh] max-w-3xl flex-col items-center justify-center px-6 text-center">
        <h1 className="text-3xl font-bold">{result.status === "not-found" ? "Producto no encontrado" : "No pudimos cargar el producto"}</h1>
        <p className="mt-3 text-slate-600">Verifica el producto o intenta nuevamente.</p>
        <Link href="/productos" className="mt-6 flex items-center gap-2 bg-brand-primary px-5 py-3 text-brand-text-claro">
          <ArrowLeft className="h-4 w-4" />Volver al catálogo
        </Link>
      </section>
    );

  const { product, related } = result;

  // Acceso "crudo" a campos que pueden venir directo del backend (inventory,
  // images) y que no necesariamente están tipados en Product
  const backendProduct = product as unknown as { inventory?: { productName?: string; stock?: string | number; totalStock?: number }; images?: Array<string | { id?: string; url?: string; imageUrl?: string; sortOrder?: number }> };

  // --- Normalización de datos para mostrar en la UI ---

  // Nombre del producto: prueba varias fuentes posibles en orden de preferencia
  const name = product.commercialName ?? product.nombre ?? backendProduct.inventory?.productName ?? "Producto";

  // Stock total: también prueba varias fuentes posibles
  const stock = Number(product.stockTotal ?? product.stock ?? backendProduct.inventory?.totalStock ?? backendProduct.inventory?.stock ?? 0);

  // Precio actual (con posible descuento aplicado) y precio original
  const price = product.effectivePrice ?? product.precio;
  const original = product.salePrice;

  // Descripción del producto (limpia espacios)
  const description = String(product.description ?? product.descripcion ?? "").trim();

  // Porcentaje de descuento: puede venir como número directo o como objeto { percentage }
  const rawDiscount = product.discount as unknown;
  const discountPercentage = typeof rawDiscount === "number" ? rawDiscount : (rawDiscount && typeof rawDiscount === "object" && "percentage" in rawDiscount ? Number((rawDiscount as { percentage?: number }).percentage ?? 0) : 0);

  // Bandera: ¿hay un descuento activo? (porcentaje > 0 y precio actual menor al original)
  const hasActiveDiscount = discountPercentage > 0 && Number(price) < Number(original ?? price);

  // Construye el array de imágenes desde el formato "crudo" del backend
  // (puede ser string simple o un objeto con url/imageUrl/sortOrder)
  const backendImages: ProductImage[] = (backendProduct.images ?? []).flatMap((image, index) => {
    const url = typeof image === "string" ? image : String(image.url ?? image.imageUrl ?? "").trim();
    return url ? [{ id: typeof image === "string" ? String(index) : String(image.id ?? index), url, alt: name, position: typeof image === "string" ? index : image.sortOrder ?? index }] : [];
  });

  // Imagen principal (puede venir como string o como objeto ProductImage)
  const primaryImage = typeof product.primaryImage === "string" ? { id: "primary", url: product.primaryImage, alt: name } : product.primaryImage;

  // Lista final de imágenes a mostrar: prioriza backendImages, luego
  // primaryImage, y como último recurso el campo legacy "imagenUrl"
  const images: ProductImage[] = backendImages.length ? backendImages : (primaryImage ? [primaryImage] : (product.imagenUrl ? [{ id: "primary", url: product.imagenUrl, alt: name }] : []));

  // Variantes "crudas" del producto (talla/color/stock) tal como vienen del backend
  const rawVariants = (product.variants ?? []) as unknown as Array<{ id?: string; sku?: string; size?: string; color?: string | { name?: string; hex?: string }; stock?: string | number; available?: boolean; stockStatus?: string }>;

  // Normaliza cada variante a la forma ProductVariant que espera el componente,
  // descartando las que no tengan talla o color (hex) válidos
  const variants: ProductVariant[] = rawVariants.flatMap((variant, index) => {
    const size = String(variant.size ?? "").trim();
    const rawColor = variant.color;
    const hex = typeof rawColor === "string" ? rawColor.trim() : String(rawColor?.hex ?? "").trim();
    const colorName = typeof rawColor === "string" ? rawColor : String(rawColor?.name ?? hex);
    const variantStock = Number(variant.stock ?? 0);
    if (!size || !hex) return []; // variante inválida -> se omite
    return [{
      id: String(variant.id ?? index),
      sku: String(variant.sku ?? variant.id ?? index),
      size,
      color: { name: colorName, hex },
      stock: variantStock,
      // disponible si el flag "available" viene explícito, o si no está
      // marcada como OUT_OF_STOCK y tiene stock > 0
      available: variant.available ?? (variant.stockStatus !== "OUT_OF_STOCK" && variantStock > 0)
    }];
  });

// --- Render de la página ---
  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-3 sm:px-6">
            {/* Migas de pan (breadcrumb) */}
      <nav aria-label="Ruta de navegación" className="flex items-center gap-2 bg-brand-primary-soft px-5 py-4 text-xs text-slate-600">
        <Link href="/" className="transition-colors hover:text-brand-primary-hover hover:underline">Inicio</Link>
        <span aria-hidden="true">›</span>
        <Link href="/productos" className="transition-colors hover:text-brand-primary-hover hover:underline">Producto</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page" className="font-medium text-brand-primary">Detalle</span>
      </nav>

      {/* Encabezado con el nombre del producto (márgenes reducidos) */}
      <header className="border-b border-[#e5e7eb] pb-3 pt-5">
        <h1 className="font-fredoka text-4xl font-normal leading-tight text-brand-text-oscuro sm:text-3xl lg:text-[34px]">
          {name}
        </h1>

        <p className="mt-2 text-base font-bold text-brand-primary">
          Detalles del producto
        </p>
      </header>

      {/* Cuerpo principal: galería de imágenes + info/opciones del producto */}
      <article className="mt-6 grid gap-8 lg:grid-cols-[1.1fr_.9fr] lg:items-start">
        <ProductGallery images={images} productName={name} />

        <div className="min-w-0">
          {/* Precio, precio tachado (si hay descuento), badge de % y stock */}
          <div className="flex flex-wrap items-center gap-3">
            <span className={`text-2xl font-bold ${hasActiveDiscount ? "text-brand-danger" : "text-[#1822d9]"}`}>
              {money.format(Number(price) || 0)}
            </span>
            {hasActiveDiscount && original ? (
              <>
                <span className="text-sm text-slate-600 line-through">{money.format(Number(original) || 0)}</span>
                <span className="rounded bg-brand-danger px-1.5 py-0.5 text-xs font-bold text-white">-{discountPercentage}%</span>
              </>
            ) : null}
            <span className="rounded-md bg-[#eefaf1] px-3 py-1 text-xs font-semibold text-[#1c8b3d]">
              {stock} En Stock
            </span>
          </div>

          {/* Descripción (solo si existe) */}
          {description && (
            <section className="mt-4">
              <h2 className="text-sm font-bold text-black">Descripción</h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{description}</p>
            </section>
          )}

          {/* Selector de talla/color/cantidad, botón de agregar al carrito, etc. */}
          <div className="mt-5">
            <ProductOptions product={product} variants={variants} />
          </div>
        </div>
      </article>

      {/* Sección de productos relacionados (solo si hay al menos 1) */}
      {related.length > 0 && (
        <section className="mt-14 border-t border-slate-200 pt-8">
          <h2 className="text-2xl font-bold">También te puede interesar</h2>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {related.map(item => <ProductCard key={item.id} product={item} />)}
          </div>
        </section>
      )}
    </main>
  );
}
