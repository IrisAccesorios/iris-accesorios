import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { isValidElement } from "react";
import { loadSourceModule } from "../src/features/password-recovery/tests/recovery-test-utils.mjs";

const product = { id: "p1", nombre: "Anillo", precio: 15, stock: 5, imagenUrl: "/anillo.jpg" };
const gold = { id: "gold", color: { name: "Dorado", hex: "#a98720" }, stock: 5, available: true };
const silver = { id: "silver", color: { name: "Plateado", hex: "#dadada" }, stock: 5, available: true };
const stub = () => null;

function findElement(node, matches) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const result = findElement(child, matches);
      if (result) return result;
    }
  }
  if (!isValidElement(node)) return undefined;
  return matches(node) ? node : findElement(node.props.children, matches);
}

function componentRenderer(file, overrides, hooks = {}, globals) {
  const state = [];
  let cursor = 0;
  const { default: Component } = loadSourceModule(
    new URL(`../src/components/products/${file}`, import.meta.url),
    {
      react: {
        useState(initial) {
          const index = cursor++;
          if (!Object.hasOwn(state, index)) state[index] = initial;
          return [state[index], (value) => { state[index] = value; }];
        },
        useEffect: stub,
        useSyncExternalStore: () => null,
        ...hooks,
      },
      ...overrides,
    },
    globals,
  );
  return (props) => {
    cursor = 0;
    return Component(props);
  };
}

function setupCard(variants, addToCart) {
  const Image = () => null;
  const Notification = stub;
  const Modal = () => null;
  const buyNow = [];
  const routes = [];
  const render = componentRenderer("ProductCard.tsx", {
    "next/image": { __esModule: true, default: Image },
    "next/link": { __esModule: true, default: stub },
    "next/navigation": { useRouter: () => ({ push: (route) => routes.push(route) }) },
    "@/hooks/cart/useCart": { useCart: () => ({ addToCart }) },
    "@/lib/buy-now": { saveBuyNowSelection: (selection) => buyNow.push(selection) },
    "@/lib/api-client": { apiRequest: async () => ({ data: { ...product, variants } }) },
    "@/lib/product-variants": { normalizeProductVariants: (list = []) => list, usesVariantCombinations: () => false },
    "@/lib/auth-session": {},
    "@/services/favorites/favorites.service": {},
    "@/components/cart/CartNotification": { __esModule: true, default: Notification },
    "@/components/products/BuyNowVariantModal": { __esModule: true, default: Modal },
  });
  const card = () => render({ product: { ...product, variants } });
  return {
    buyNow,
    routes,
    add: () => findElement(card(), ({ props }) => props["aria-label"] === "Agregar Anillo al carrito").props.onClick(),
    buy: () => findElement(card(), ({ type, props }) => type === "button" && props.children === "Comprar ahora").props.onClick(),
    modal: () => findElement(card(), ({ type }) => type === Modal),
    notification: () => findElement(card(), ({ type }) => type === Notification),
    image: () => findElement(card(), ({ type }) => type === Image),
    article: () => findElement(card(), ({ type }) => type === "article"),
  };
}

test("quick add still submits the sole variant and leaves the card free of cart notices", async () => {
  const added = [];
  const card = setupCard([gold], async (item, variant, quantity) => added.push([item.id, variant.id, quantity]));
  card.add();
  await setImmediate();
  assert.deepEqual(added, [["p1", "gold", 1]]);
  assert.equal(card.notification(), undefined);
});

test("variant selection still submits the chosen quantity and closes after a cart error without a card notice", async () => {
  const added = [];
  const card = setupCard([gold, silver], async (item, variant, quantity) => {
    added.push([item.id, variant.id, quantity]);
    throw new Error("Stock insuficiente");
  });
  card.add();
  await setImmediate();
  await card.modal().props.onConfirm(silver, 2);
  assert.deepEqual(added, [["p1", "silver", 2]]);
  assert.equal(card.modal(), undefined);
  assert.equal(card.notification(), undefined);
});

test("buy now still saves the selected variant and opens checkout", () => {
  const card = setupCard([gold], stub);
  card.buy();
  card.modal().props.onConfirm(gold, 2);
  assert.equal(card.buyNow[0].item.variantId, "gold");
  assert.equal(card.buyNow[0].item.quantity, 2);
  assert.deepEqual(card.routes, ["/checkout?source=buy-now"]);
});

test("clicking the product photo navigates without adding to the cart", () => {
  const added = [];
  const card = setupCard([gold], async (...args) => added.push(args));
  const article = card.article();
  article.props.onClick({
    target: { closest: () => null },
    currentTarget: article,
  });

  assert.deepEqual(card.routes, ["/producto/p1"]);
  assert.deepEqual(added, []);
  assert.ok(card.image());
});

test("carousel controls track measured overflow, scrolling, resizing and cleanup", () => {
  let effect;
  let resize;
  let onScroll;
  let disconnected = false;
  const scrollCalls = [];
  const container = {
    children: [{}],
    clientWidth: 1056,
    scrollWidth: 776,
    scrollLeft: 0,
    addEventListener: (_, callback) => { onScroll = callback; },
    removeEventListener: (_, callback) => { assert.equal(callback, onScroll); onScroll = undefined; },
    scrollBy: ({ left }) => scrollCalls.push(left),
  };
  const render = componentRenderer("ProductCarousel.tsx", {
    "@/components/products/ProductCard": { __esModule: true, default: stub },
  }, {
    useEffect: (setup) => { effect = setup; },
    useRef: () => ({ current: container }),
  }, {
    ResizeObserver: class {
      constructor(callback) { resize = callback; }
      observe() {}
      disconnect() { disconnected = true; }
    },
  });
  const props = {
    products: Array.from({ length: 4 }, (_, id) => ({ ...product, id })),
    sectionLabel: "Novedades",
  };
  render(props);
  const carousel = findElement(render(props), ({ props }) =>
    typeof props.className === "string" && props.className.includes("snap-x"),
  );
  const firstItem = carousel.props.children[0];
  assert.match(firstItem.props.className, /flex-\[0_0_100%\]/);
  const cleanup = effect();
  const arrow = (side) => findElement(render(props), ({ props }) => props["aria-label"]?.startsWith(side));

  for (const width of [232, 504, 776, 1048]) {
    container.scrollWidth = width;
    resize();
    assert.equal(arrow("Ver productos anteriores"), undefined);
    assert.equal(arrow("Ver más productos"), undefined);
  }

  container.clientWidth = 976;
  resize();
  assert.equal(arrow("Ver productos anteriores"), undefined);
  arrow("Ver más productos").props.onClick();
  assert.ok(scrollCalls[0] > 0);

  container.scrollLeft = 30;
  onScroll();
  assert.ok(arrow("Ver productos anteriores"));
  assert.ok(arrow("Ver más productos"));

  container.scrollLeft = 71.5;
  onScroll();
  assert.equal(arrow("Ver más productos"), undefined);
  arrow("Ver productos anteriores").props.onClick();
  assert.ok(scrollCalls[1] < 0);

  cleanup();
  assert.ok(disconnected);
  assert.equal(onScroll, undefined);
});
