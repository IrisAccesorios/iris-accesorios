"use client";

import {
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

interface NotificationsPaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

function getVisiblePages(
  currentPage: number,
  totalPages: number,
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from(
      { length: totalPages },
      (_, index) => index + 1,
    );
  }

  if (currentPage <= 4) {
    return [
      1,
      2,
      3,
      4,
      5,
      "ellipsis",
      totalPages,
    ];
  }

  if (currentPage >= totalPages - 3) {
    return [
      1,
      "ellipsis",
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }

  return [
    1,
    "ellipsis",
    currentPage - 1,
    currentPage,
    currentPage + 1,
    "ellipsis",
    totalPages,
  ];
}

export function NotificationsPagination({
  currentPage,
  totalPages,
  onPageChange,
}: NotificationsPaginationProps) {
  if (totalPages <= 1) {
    return null;
  }

  const visiblePages = getVisiblePages(
    currentPage,
    totalPages,
  );

  return (
    <nav
      aria-label="Paginación de notificaciones"
      className="flex flex-wrap items-center justify-center gap-1"
    >
      <button
        type="button"
        aria-label="Página anterior"
        disabled={currentPage === 1}
        onClick={() =>
          onPageChange(currentPage - 1)
        }
        className="flex size-9 items-center justify-center rounded-md border border-gray-300 bg-white text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ChevronLeft
          aria-hidden="true"
          className="size-4"
        />
      </button>

      {visiblePages.map((page, index) => {
        if (page === "ellipsis") {
          return (
            <span
              key={`ellipsis-${index}`}
              className="flex size-9 items-center justify-center text-sm text-gray-500"
            >
              ...
            </span>
          );
        }

        const isActive =
          page === currentPage;

        return (
          <button
            key={page}
            type="button"
            aria-label={`Ir a la página ${page}`}
            aria-current={
              isActive
                ? "page"
                : undefined
            }
            onClick={() =>
              onPageChange(page)
            }
            className={`flex size-9 items-center justify-center rounded-md border text-sm font-medium transition ${
              isActive
                ? "border-brand-primary bg-brand-primary text-white"
                : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
            }`}
          >
            {page}
          </button>
        );
      })}

      <button
        type="button"
        aria-label="Página siguiente"
        disabled={
          currentPage === totalPages
        }
        onClick={() =>
          onPageChange(currentPage + 1)
        }
        className="flex size-9 items-center justify-center rounded-md border border-gray-300 bg-white text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ChevronRight
          aria-hidden="true"
          className="size-4"
        />
      </button>
    </nav>
  );
}