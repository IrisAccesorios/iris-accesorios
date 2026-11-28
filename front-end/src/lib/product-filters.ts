export const IRIS_FILTER_GROUPS = [
  { key: "material", param: "materials", aliases: ["material"], label: "Material" },
  { key: "color_base", param: "baseColors", aliases: ["colorBase", "color_base"], label: "Color base" },
  { key: "color_detail", param: "detailColors", aliases: ["colorDetail", "color_detail"], label: "Color de pieza o detalle" },
] as const;

export type IrisFilterKey = (typeof IRIS_FILTER_GROUPS)[number]["key"];
export type IrisSelections = Record<IrisFilterKey, string[]>;

export const EMPTY_IRIS_SELECTIONS: IrisSelections = {
  material: [],
  color_base: [],
  color_detail: [],
};

const filterKeys = [
  "categoryId", "brand", "gender", "size", "minPrice", "maxPrice", "availability", "hasDiscount",
] as const;

export type ProductFilterValues = Record<(typeof filterKeys)[number], string> & {
  search: string;
  sortBy: string;
  order: string;
  iris: IrisSelections;
  irisSwatches?: Partial<Record<"color_base" | "color_detail", string>>;
};

export type IrisFilterOption = { code: string; label: string };
export type IrisFilterOptions = Partial<Record<IrisFilterKey, IrisFilterOption[]>>;
export type IrisOptionsResult = { options: IrisFilterOptions; hasError: boolean };

export function readIrisSelections(
  params: Record<string, string | string[] | undefined>,
): IrisSelections {
  const selections = { ...EMPTY_IRIS_SELECTIONS };
  for (const { key, param, aliases } of IRIS_FILTER_GROUPS) {
    const values = [param, ...aliases].flatMap((name) => params[name] ?? []);
    selections[key] = [...new Set(values.flatMap((value) => value.split(","))
      .map((value) => value.trim()).filter(Boolean))];
  }
  return selections;
}

export function hasProductFilters(filters: ProductFilterValues): boolean {
  return filterKeys.some((key) => Boolean(filters[key])) ||
    IRIS_FILTER_GROUPS.some(({ key }) => filters.iris[key].length > 0);
}

export function clearProductFilters(filters: ProductFilterValues): ProductFilterValues {
  const next = { ...filters, iris: EMPTY_IRIS_SELECTIONS, irisSwatches: undefined };
  for (const key of filterKeys) next[key] = "";
  return next;
}

export function buildProductQuery(
  filters: ProductFilterValues,
  { page, limit }: { page: number; limit: number },
  includeSwatches = true,
): URLSearchParams {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  for (const key of ["search", ...filterKeys, "sortBy", "order"] as const) {
    if (filters[key]) query.set(key, filters[key]);
  }
  for (const { key, param } of IRIS_FILTER_GROUPS) {
    for (const value of filters.iris[key]) query.append(param, value);
    if (includeSwatches && key !== "material" && filters.iris[key].length) {
      const swatch = filters.irisSwatches?.[key];
      if (swatch) query.set(`${param}Swatch`, swatch);
    }
  }
  return query;
}
