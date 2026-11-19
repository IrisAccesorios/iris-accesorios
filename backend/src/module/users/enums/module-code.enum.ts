export enum ModuleCode {
  DASHBOARD = 'dashboard',
  SUPPLIERS = 'suppliers',
  PURCHASES = 'purchases',
  PRODUCTS = 'products',
  INVENTORY = 'inventory',
  CUSTOMERS = 'customers',
  POS = 'pos',
  ORDERS = 'orders',
  SALES = 'sales',
  TEAM = 'team',
  CMS = 'cms',
}

export const VALID_MODULE_CODES: readonly ModuleCode[] = Object.freeze(
  Object.values(ModuleCode),
);

export function isValidModuleCode(code: string): code is ModuleCode {
  return VALID_MODULE_CODES.includes(code as ModuleCode);
}
