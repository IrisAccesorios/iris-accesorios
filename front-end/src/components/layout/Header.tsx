"use client";

import {
  AUTH_SESSION_CHANGED_EVENT,
  clearAuthSession,
  hasActiveSession,
  readSessionUser,
} from "@/lib/auth-session";
import {
  ChevronDown,
  House,
  LayoutGrid,
  LogIn,
  Menu,
  Search,
  ShoppingCart,
  User,
  UserPlus,
  X,
} from "lucide-react";
import Link from "next/link";
import { flushSync } from "react-dom";
import {
  usePathname,
  useRouter,
} from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";

import { MiniCart } from "@/components/cart/MiniCart";
import Logo from "@/components/brand/Logo";
import { BenefitsBar } from "@/components/layout/BenefitsBar";
import { AccountNavigation } from "@/components/portal/PortalNavigation";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { useCart } from "@/hooks/cart/useCart";
import { usePublicCategories } from "@/hooks/categories/usePublicCategories";
import { logoutUser } from "@/services/auth/auth.service";

const SEARCH_DEBOUNCE_MS = 500;

export default function Header() {
  const pathname = usePathname();
  const router = useRouter();

  const accountRef =
    useRef<HTMLDivElement>(null);

  const categoriesRef =
    useRef<HTMLDivElement>(null);

  const [
    mobileOpen,
    setMobileOpen,
  ] = useState(false);

  const [
    mobileCategoriesOpen,
    setMobileCategoriesOpen,
  ] = useState(false);

  const [
    categoriesOpen,
    setCategoriesOpen,
  ] = useState(false);

  const [
    accountOpen,
    setAccountOpen,
  ] = useState(false);

  const [
    cartOpen,
    setCartOpen,
  ] = useState(false);

  const [
    authenticated,
    setAuthenticated,
  ] = useState(false);

  const [
    userName,
    setUserName,
  ] = useState("Mi cuenta");

  const [searchInput, setSearchInput] = useState("");
  const [logoutTrigger, setLogoutTrigger] = useState<HTMLButtonElement | null>(null);
  const lastSearchDestination = useRef<string | null>(null);
  const searchTimeout = useRef<number | undefined>(undefined);
  const [isSearchPending, startSearchTransition] = useTransition();

  const {
    categories,
    isLoading: categoriesLoading,
    hasError: categoriesError,
  } = usePublicCategories();

  const {
    items,
    totalItems,
    subtotal,
    discountTotal,
    total,
    removeFromCart,
  } = useCart();

  useEffect(() => {
    const sync = () => {
      const user =
        readSessionUser() as
          | Record<string, unknown>
          | null;

      setAuthenticated(
        hasActiveSession(),
      );

      setUserName(
        String(
          user?.nombre ??
            user?.name ??
            user?.fullName ??
            "Mi cuenta",
        ),
      );
    };

    sync();

    window.addEventListener(
      "storage",
      sync,
    );

    window.addEventListener(
      AUTH_SESSION_CHANGED_EVENT,
      sync,
    );

    return () => {
      window.removeEventListener(
        "storage",
        sync,
      );

      window.removeEventListener(
        AUTH_SESSION_CHANGED_EVENT,
        sync,
      );
    };
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow =
      mobileOpen
        ? "hidden"
        : "";

    return () => {
      document.body.style.overflow =
        "";
    };
  }, [mobileOpen]);

  useEffect(() => {
    return () => window.clearTimeout(searchTimeout.current);
  }, []);

  useEffect(() => {
    const close = (
      event: MouseEvent,
    ) => {
      const target =
        event.target as Node;

      if (
        accountRef.current &&
        !accountRef.current.contains(
          target,
        )
      ) {
        setAccountOpen(false);
      }

      if (
        categoriesRef.current &&
        !categoriesRef.current.contains(
          target,
        )
      ) {
        setCategoriesOpen(false);
      }
    };

    document.addEventListener(
      "mousedown",
      close,
    );

    return () =>
      document.removeEventListener(
        "mousedown",
        close,
      );
  }, []);

  const cancelPendingSearch = () => {
    window.clearTimeout(searchTimeout.current);
    searchTimeout.current = undefined;
  };

  const closeMobileMenu = () => {
    cancelPendingSearch();
    setMobileOpen(false);
    setMobileCategoriesOpen(false);
  };

  const confirmMobileLogout = () => {
    const request = logoutUser();
    flushSync(() => {
      setLogoutTrigger(null);
      closeMobileMenu();
      clearAuthSession();
    });
    router.replace("/");
    void request.catch(() => undefined);
  };

  const executeSearch = (input: string) => {
    cancelPendingSearch();
    const query = input.trim();

    if (query && mobileOpen) closeMobileMenu();

    const onCatalog = window.location.pathname === "/productos";
    const params = new URLSearchParams(onCatalog ? window.location.search : "");
    const currentParams = params.toString();
    const changesSearch = query ? params.get("search") !== query : params.has("search");

    if (query) params.set("search", query);
    else params.delete("search");

    if (onCatalog && (changesSearch || (query && params.has("page")))) {
      params.set("page", "1");
    }

    const nextParams = params.toString();
    const destination = nextParams ? `/productos?${nextParams}` : "/productos";
    const atDestination = onCatalog && nextParams === currentParams;

    if (isSearchPending ? lastSearchDestination.current === destination : atDestination) {
      return;
    }

    lastSearchDestination.current = destination;
    startSearchTransition(() => router.push(destination));
  };

  const updateSearch = (input: string) => {
    cancelPendingSearch();
    setSearchInput(input);

    if (input.trim()) {
      searchTimeout.current = window.setTimeout(
        () => executeSearch(input),
        SEARCH_DEBOUNCE_MS,
      );
    } else if (window.location.pathname === "/productos") {
      executeSearch(input);
    }
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    executeSearch(searchInput);
  };

  const closeCategoryMenus = () => {
    setCategoriesOpen(false);
    closeMobileMenu();
  };

  const searchSubmitButton = (
    <button
      type="submit"
      aria-label="Ejecutar búsqueda"
      className="-mx-1.5 flex shrink-0 cursor-pointer items-center self-stretch px-1.5 focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <Search className="h-4 w-4 text-brand-navbar-text" aria-hidden="true" />
    </button>
  );

  const categoryLinks = (
    <>
      <Link
        href="/productos"
        onClick={
          closeCategoryMenus
        }
        className="block rounded-md px-4 py-2 text-sm font-semibold hover:bg-brand-navbar-hover"
      >
        Todos los productos
      </Link>

      {categoriesLoading ? (
        <p className="px-4 py-2 text-sm text-slate-500">
          Cargando categorías...
        </p>
      ) : categoriesError ? (
        <p className="max-w-64 px-4 py-2 text-sm leading-5 text-red-600">
          No pudimos conectarnos
          al servidor. Inténtalo
          más tarde.
        </p>
      ) : categories.length ===
        0 ? (
        <p className="px-4 py-2 text-sm text-slate-500">
          No hay categorías
          disponibles.
        </p>
      ) : (
        categories.map(
          (category) => (
            <Link
              key={category.id}
              href={`/productos?categoryId=${category.id}`}
              onClick={
                closeCategoryMenus
              }
              className="block rounded-md px-4 py-2 text-sm hover:bg-brand-navbar-hover"
            >
              {category.name}
            </Link>
          ),
        )
      )}
    </>
  );

  return (
    <header className="sticky top-0 z-50 border-b border-brand-navbar-border bg-brand-navbar text-brand-navbar-text">
      <BenefitsBar className="hidden lg:block" />

      <div className="mx-auto flex h-[76px] max-w-[1440px] items-center gap-5 px-5 sm:px-8 lg:gap-10">
        <button
          type="button"
          className="lg:hidden"
          onClick={() =>
            setMobileOpen(true)
          }
          aria-label="Abrir menú"
        >
          <Menu className="h-5 w-5" />
        </button>

        <Logo placement="store_header" size="lg" priority />

        <div
          ref={categoriesRef}
          className="relative hidden lg:block"
        >
          <button
            type="button"
            className="flex items-center gap-3 px-3 py-2 text-sm"
            onClick={() =>
              setCategoriesOpen(
                (value) =>
                  !value,
              )
            }
            aria-expanded={
              categoriesOpen
            }
          >
            Categorías

            <ChevronDown className="h-4 w-4" />
          </button>

          {categoriesOpen ? (
            <div className="absolute left-0 top-12 min-w-56 rounded-lg border border-brand-navbar-border bg-brand-navbar p-2 shadow-[0_10px_30px_rgba(15,23,42,0.12)]">
              {categoryLinks}
            </div>
          ) : null}
        </div>

        <form
          onSubmit={submitSearch}
          className="ml-auto hidden w-full max-w-sm items-center rounded border border-brand-navbar-text px-3 text-brand-navbar-text transition focus-within:border-brand-primary focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-primary md:flex"
        >
          {searchSubmitButton}

          <input
            value={searchInput}
            onChange={(event) => updateSearch(event.target.value)}
            className="h-10 w-full bg-transparent px-2 text-sm text-brand-navbar-text outline-none placeholder:text-brand-navbar-text/60 focus:outline-none focus-visible:outline-none focus-visible:ring-0"
            placeholder="Buscar Productos"
            aria-label="Buscar productos"
          />
        </form>

        <button
          type="button"
          onClick={() =>
            setCartOpen(true)
          }
          aria-label={`Abrir carrito. ${totalItems} productos`}
          className="relative ml-auto rounded-full p-2 transition-colors hover:bg-brand-navbar-hover md:ml-0"
        >
          <ShoppingCart className="h-5 w-5" />

          {totalItems > 0 ? (
            <span
              className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-primary px-1 text-[10px] font-semibold text-brand-on-primary"
              aria-hidden="true"
            >
              {totalItems > 99
                ? "99+"
                : totalItems}
            </span>
          ) : null}
        </button>

        <div
          className="relative"
          ref={accountRef}
        >
          {authenticated ? (
            <Link
              href="/cuenta"
              aria-label={`Abrir cuenta de ${userName}`}
              className="flex items-center gap-2 rounded-full p-2 hover:bg-brand-navbar-hover"
            >
              <span className="rounded-full bg-brand-primary-soft p-2">
                <User
                  className="h-4 w-4"
                  aria-hidden="true"
                />
              </span>

              <span className="hidden max-w-32 truncate text-sm font-medium sm:block">
                {userName}
              </span>
            </Link>
          ) : (
            <>
              <button
                type="button"
                onClick={() =>
                  setAccountOpen(
                    (value) =>
                      !value,
                  )
                }
                aria-expanded={
                  accountOpen
                }
                className="flex items-center gap-1 rounded-full p-2 hover:bg-brand-navbar-hover"
                aria-label="Menú de usuario"
              >
                <User className="h-5 w-5" />

                <ChevronDown className="h-3 w-3" />
              </button>

              {accountOpen ? (
                <div className="absolute right-0 top-12 w-56 rounded-lg border border-brand-navbar-border bg-brand-navbar p-2 shadow-xl">
                  <Link
                    href="/login"
                    onClick={() =>
                      setAccountOpen(
                        false,
                      )
                    }
                    className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-brand-navbar-hover"
                  >
                    <LogIn className="h-4 w-4" />
                    Iniciar sesión
                  </Link>

                  <Link
                    href="/registro"
                    onClick={() =>
                      setAccountOpen(
                        false,
                      )
                    }
                    className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-brand-navbar-hover"
                  >
                    <UserPlus className="h-4 w-4" />
                    Registrarse
                  </Link>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>

      {mobileOpen ? (
        <div
          className="fixed inset-0 z-[60] bg-black/30 lg:hidden"
          onMouseDown={(
            event,
          ) => {
            if (
              event.target ===
              event.currentTarget
            ) {
              closeMobileMenu();
            }
          }}
        >
          <aside aria-label="Menú de la tienda" className="h-full w-[min(92vw,360px)] overflow-y-auto overscroll-contain bg-brand-navbar px-4 pb-6 text-brand-navbar-text shadow-2xl">
            <div className="-mx-4 flex items-center justify-between border-b border-brand-navbar-border bg-brand-navbar-accent-soft px-5 py-3">
              <Logo placement="store_header" size="sm" />

              <button
                type="button"
                onClick={
                  closeMobileMenu
                }
                aria-label="Cerrar menú"
                className="grid size-11 place-items-center rounded-full text-brand-primary hover:bg-brand-navbar-hover focus-visible:outline-2 focus-visible:outline-brand-primary"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={
                submitSearch
              }
              className="mt-4 flex items-center rounded-xl border border-brand-navbar-border bg-brand-surface-muted px-3 text-brand-navbar-text transition focus-within:border-brand-primary focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-primary"
            >
              {searchSubmitButton}

              <input
                value={searchInput}
                onChange={(event) => updateSearch(event.target.value)}
                className="h-11 min-w-0 flex-1 bg-transparent px-2 text-brand-navbar-text outline-none placeholder:text-brand-navbar-text/60"
                placeholder="Buscar productos"
                aria-label="Buscar productos"
              />
            </form>

            <nav aria-label="Menú principal" className="mt-4 space-y-1">
              <Link
                href="/"
                onClick={
                  closeMobileMenu
                }
                aria-current={pathname === "/" ? "page" : undefined}
                className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium text-brand-text-oscuro hover:bg-brand-navbar-hover aria-[current=page]:bg-brand-navbar-accent-soft"
              >
                <House className="size-5 text-brand-primary" aria-hidden="true" />
                Inicio
              </Link>

              <div>
                <button
                  type="button"
                  onClick={() =>
                    setMobileCategoriesOpen(
                      (
                        value,
                      ) =>
                        !value,
                    )
                  }
                  aria-expanded={
                    mobileCategoriesOpen
                  }
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-brand-text-oscuro hover:bg-brand-navbar-hover aria-expanded:bg-brand-navbar-accent-soft"
                >
                  <LayoutGrid className="size-5 text-brand-primary" aria-hidden="true" />
                  Categorías

                  <ChevronDown
                    aria-hidden="true"
                    className={`ml-auto h-4 w-4 text-brand-primary transition-transform ${
                      mobileCategoriesOpen
                        ? "rotate-180"
                        : ""
                    }`}
                  />
                </button>

                {mobileCategoriesOpen ? (
                  <div className="ml-5 mt-1 border-l border-brand-navbar-border pl-2">
                    {
                      categoryLinks
                    }
                  </div>
                ) : null}
              </div>
            </nav>
            {authenticated && (
              <section aria-labelledby="mobile-account-title" className="mt-5 rounded-2xl border border-brand-navbar-border bg-brand-surface-muted p-2">
                <h2 id="mobile-account-title" className="px-3 pb-1 pt-2 text-sm font-semibold text-brand-primary">Mi cuenta</h2>
                <AccountNavigation
                  mobile
                  onNavigate={closeMobileMenu}
                  onLogout={(event) => setLogoutTrigger(event.currentTarget)}
                />
              </section>
            )}
          </aside>
        </div>
      ) : null}

      <ConfirmDialog
        isOpen={logoutTrigger !== null}
        title="¿Cerrar sesión?"
        description="¿Estás seguro de que deseas cerrar tu sesión?"
        confirmLabel="Cerrar sesión"
        variant="danger"
        returnFocusTo={logoutTrigger}
        onConfirm={confirmMobileLogout}
        onCancel={() => setLogoutTrigger(null)}
      />

      <MiniCart
        isOpen={cartOpen}
        onClose={() =>
          setCartOpen(false)
        }
        items={items}
        totalItems={
          totalItems
        }
        subtotal={subtotal}
        discountTotal={
          discountTotal
        }
        total={total}
        onRemove={
          removeFromCart
        }
      />
    </header>
  );
}
