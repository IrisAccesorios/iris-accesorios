export interface Branch {
  id: string;
  code: string;
  name: string;
  departmentId: number | null;
  departmentName: string | null;
  districtId: number | null;
  districtName: string | null;
  address: string | null;
  phone: string | null;
  isActive: boolean;
  allowsPickup: boolean;
}

export interface BranchFormValues {
  code: string;
  name: string;
  departmentId: string;
  districtId: string;
  address: string;
  phone: string;
  allowsPickup: boolean;
}

export interface BranchLocationOption {
  id: number;
  name: string;
  code?: string;
}

export type BranchFormMode = "create" | "edit";
