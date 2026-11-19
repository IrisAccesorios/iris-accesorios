import { ProductsCatalog } from "@/features/productos/components/ProductsCatalog";
import ModuleHeader from "@/components/ui/ModuleHeader";

export default function ProductosPage() {
  return <><ModuleHeader title="Productos" description="Administra los productos y su publicación en el catálogo." /><ProductsCatalog /></>;
}
