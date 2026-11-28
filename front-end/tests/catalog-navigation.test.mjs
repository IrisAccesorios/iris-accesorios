import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidElement } from "react";
import { loadSourceModule } from "../src/features/password-recovery/tests/recovery-test-utils.mjs";

const load = (file, overrides, globals) =>
  loadSourceModule(new URL(`../src/${file}`, import.meta.url), overrides, globals);
const productFilters = load("lib/product-filters.ts", {}, { URLSearchParams });
const pagination = load("constants/product-pagination.ts");
const origin = "https://catalog.example.test";

function findElement(node, matches) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, matches);
      if (found) return found;
    }
  }
  if (!isValidElement(node)) return undefined;
  return matches(node) ? node : findElement(node.props.children, matches);
}

function setupHeader(href) {
  const calls = [];
  const callbacks = new Map();
  const state = [];
  let cursor = 0;
  let timer = 0;
  const window = {
    location: new URL(href, origin),
    setTimeout(callback, delay) {
      callbacks.set(++timer, { callback, delay });
      return timer;
    },
    clearTimeout(id) {
      callbacks.delete(id);
    },
  };
  const ignored = () => null;
  const { default: Header } = load("components/layout/Header.tsx", {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!Object.hasOwn(state, index)) state[index] = initial;
        return [state[index], (value) => { state[index] = value; }];
      },
      useRef(initial) {
        const index = cursor++;
        return state[index] ??= { current: initial };
      },
      useEffect: ignored,
      useTransition: () => [false, (update) => update()],
    },
    "next/navigation": {
      usePathname: () => window.location.pathname,
      useRouter: () => ({ push: (target) => calls.push(new URL(target, origin)) }),
    },
    "next/link": { default: ignored },
    "react-dom": { flushSync: (update) => update() },
    "@/lib/auth-session": {},
    "@/components/cart/MiniCart": { MiniCart: ignored },
    "@/components/brand/Logo": { default: ignored },
    "@/components/layout/BenefitsBar": { BenefitsBar: ignored },
    "@/components/portal/PortalNavigation": { AccountNavigation: ignored },
    "@/components/ui/ConfirmDialog": { default: ignored },
    "@/hooks/cart/useCart": { useCart: () => ({ items: [], totalItems: 0 }) },
    "@/hooks/categories/usePublicCategories": { usePublicCategories: () => ({ categories: [] }) },
    "@/services/auth/auth.service": {},
  }, { window, URLSearchParams });

  function form() {
    cursor = 0;
    return findElement(Header(), ({ type }) => type === "form");
  }
  return {
    location: window.location,
    calls,
    type(value) {
      const input = findElement(form(), ({ type }) => type === "input");
      input.props.onChange({ target: { value } });
    },
    submit() {
      form().props.onSubmit({ preventDefault() {} });
    },
    runDebounce() {
      assert.equal(callbacks.size, 1);
      const [{ callback, delay }] = callbacks.values();
      assert.equal(delay, 500);
      callback();
    },
    pendingTimers: () => callbacks.size,
  };
}

test("Header keeps repeated Iris filters, legacy filters and sort when searching from the catalog", () => {
  const header = setupHeader("/productos?materials=Oro&materials=Plata&baseColors=Dorado&detailColors=Azul&categoryId=7&maxPrice=30&sortBy=salePrice&order=ASC&page=3");
  header.type(" anillo azul ");
  header.submit();
  assert.equal(header.pendingTimers(), 0);
  const [url] = header.calls;
  assert.equal(url.pathname, "/productos");
  assert.equal(url.searchParams.get("search"), "anillo azul");
  assert.deepEqual(url.searchParams.getAll("materials"), ["Oro", "Plata"]);
  assert.equal(url.searchParams.get("baseColors"), "Dorado");
  assert.equal(url.searchParams.get("detailColors"), "Azul");
  assert.equal(url.searchParams.get("categoryId"), "7");
  assert.equal(url.searchParams.get("maxPrice"), "30");
  assert.equal(url.searchParams.get("sortBy"), "salePrice");
  assert.equal(url.searchParams.get("order"), "ASC");
  assert.equal(url.searchParams.get("page"), "1");
});

test("clearing the input removes the search immediately and keeps the selected filters", () => {
  const header = setupHeader("/productos?search=anillo&materials=Oro&baseColors=Dorado&detailColors=Azul&brand=Iris&page=2");
  header.type("anillo");
  assert.equal(header.pendingTimers(), 1);
  header.type(" ");
  assert.equal(header.pendingTimers(), 0);
  assert.equal(header.calls.length, 1);
  const [url] = header.calls;
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    materials: "Oro", baseColors: "Dorado", detailColors: "Azul", brand: "Iris", page: "1",
  });
  header.location.href = url.href;
  header.submit();
  assert.equal(header.calls.length, 1);
});

test("the debounce preserves the catalog filters current when it runs", () => {
  const header = setupHeader("/productos?materials=Oro&page=2");
  header.type("anillo");
  header.location.search = "?materials=Oro&detailColors=Azul&page=2";
  header.runDebounce();
  assert.deepEqual(Object.fromEntries(header.calls[0].searchParams), {
    materials: "Oro", detailColors: "Azul", page: "1", search: "anillo",
  });
});

test("searching outside the catalog starts a fresh query", () => {
  const header = setupHeader("/cuenta?categoryId=7&page=2");
  header.type("anillo");
  header.type("");
  assert.equal(header.pendingTimers(), 0);
  assert.equal(header.calls.length, 0);
  header.type("anillo");
  header.submit();
  assert.equal(header.calls[0].pathname + header.calls[0].search, "/productos?search=anillo");
});

test("repeating a search from a later page goes back to page 1 without adding duplicates", () => {
  const header = setupHeader("/productos?search=anillo&materials=Oro&page=3");
  header.type("anillo");
  header.submit();
  assert.equal(header.calls[0].searchParams.get("page"), "1");
  header.location.href = header.calls[0].href;
  header.submit();
  assert.equal(header.calls.length, 1);
});

test("filter changes push page 1 and checkboxes reflect each URL restored from history", () => {
  const history = [new URL("/productos?search=anillo&page=3&materials=Oro", origin)];
  let index = 0;
  const router = {
    push(href, options) {
      assert.equal(options.scroll, false);
      history.splice(++index);
      history.push(new URL(href, origin));
    },
  };
  const irisOptions = {
    options: {
      material: [{ code: "Oro", label: "Oro" }],
      color_base: [{ code: "Dorado", label: "Dorado" }],
      color_detail: [{ code: "Azul", label: "Azul" }, { code: "Dorado y Morado", label: "Dorado y Morado" }, { code: "Morado", label: "Morado" }, { code: "Blanco y Negro", label: "Blanco y Negro" }],
    },
    hasError: false,
  };
  const { default: ProductFilters } = load("components/products/ProductFilters.tsx", {
    react: {
      useOptimistic: (initialFilters) => [initialFilters, () => {}],
      useTransition: () => [false, (update) => update()],
      useState: (value) => [value, () => {}],
      useRef: (current) => ({ current }),
      useEffect() {},
      use: (value) => value,
    },
    "next/navigation": { useRouter: () => router },
    "@/constants/product-pagination": pagination,
    "@/lib/product-filters": productFilters,
    "@/lib/iris-colors": load("lib/iris-colors.ts"),
  }, { URLSearchParams });

  function panel() {
    const current = history[index].searchParams;
    const params = Object.fromEntries([...new Set(current.keys())].map((key) => [key, current.getAll(key)]));
    return ProductFilters({
      initialFilters: {
        search: current.get("search"),
        categoryId: "", brand: "", gender: "", size: "", minPrice: "", maxPrice: "",
        availability: "", hasDiscount: "", sortBy: "", order: "",
        iris: productFilters.readIrisSelections(params),
        irisSwatches: {
          color_base: current.get("baseColorsSwatch") ?? undefined,
          color_detail: current.get("detailColorsSwatch") ?? undefined,
        },
      },
      irisOptions,
    });
  }

  function checkbox(label) {
    const fields = findElement(panel(), ({ props }) => props.request === irisOptions);
    const content = fields.type(fields.props);
    const swatch = findElement(content, ({ type, props }) => type === "button" && props["aria-label"] === label);
    if (swatch) return { checked: swatch.props["aria-pressed"], onChange: swatch.props.onClick };
    const option = findElement(content, ({ type, props }) =>
      type === "label" && props.children[1].props.children === label,
    );
    return option.props.children[0].props;
  }
  const checked = () => ["Oro", "Dorado", "Azul"].filter((label) => checkbox(label).checked);

  assert.equal(findElement(panel(), ({ type }) => type === "fieldset"), undefined);
  const fields = findElement(panel(), ({ props }) => props.request === irisOptions);
  assert.deepEqual(
    Array.from(fields.type(fields.props).props.children[1], ({ props }) => props.children[0].props.children),
    ["Material", "Color base", "Color de pieza o detalle"],
  );

  checkbox("Dorado").onChange();
  checkbox("Azul").onChange();
  assert.deepEqual(checked(), ["Oro", "Dorado", "Azul"]);
  assert.equal(history[index].searchParams.get("search"), "anillo");
  assert.equal(history[index].searchParams.get("page"), "1");
  index--;
  assert.deepEqual(checked(), ["Oro", "Dorado"]);
  index--;
  assert.deepEqual(checked(), ["Oro"]);
  index++;
  assert.deepEqual(checked(), ["Oro", "Dorado"]);
  index++;
  assert.deepEqual(checked(), ["Oro", "Dorado", "Azul"]);

  checkbox("Azul").onChange();
  assert.deepEqual(checked(), ["Oro", "Dorado"]);
  const clear = findElement(panel(), ({ type, props }) => type === "button" && props.children === "Limpiar filtros");
  clear.props.onClick();
  assert.deepEqual(checked(), []);
  assert.equal(history[index].searchParams.get("search"), "anillo");
  assert.equal(history[index].searchParams.get("page"), "1");
  index--;
  assert.deepEqual(checked(), ["Oro", "Dorado"]);
  checkbox("Morado").onChange();
  assert.deepEqual(history[index].searchParams.getAll("detailColors"), ["Dorado y Morado", "Morado"]);
  assert.equal(checkbox("Morado").checked, true);
  assert.equal(history[index].searchParams.get("baseColors"), "Dorado");
  checkbox("Negro").onChange();
  assert.deepEqual(history[index].searchParams.getAll("detailColors"), ["Blanco y Negro"]);
  assert.equal(checkbox("Negro").checked, true);
  assert.equal(checkbox("Blanco").checked, false);
  checkbox("Blanco").onChange();
  assert.equal(checkbox("Blanco").checked, true);
  assert.equal(checkbox("Negro").checked, false);
  index--;
  assert.equal(checkbox("Negro").checked, true);
});
