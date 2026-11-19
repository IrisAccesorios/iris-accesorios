/** Domain-neutral metadata; feature-specific fields stay in local types. */
export interface PaginationMetadata {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
