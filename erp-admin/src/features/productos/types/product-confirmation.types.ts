import type {
  ProductFormSchema,
} from "@/features/productos/schemas/product.schema";

import type {
  ProductVariantConfig,
} from "./product-variant.types";

export interface PendingProductSubmission {
  values: ProductFormSchema;
  files: File[];
  variantConfigs: ProductVariantConfig[];
}
