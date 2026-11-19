-- SOLO LECTURA. Ejecutar preferiblemente sobre una copia restaurada.
-- No modifica tablas, registros, índices ni historial.

-- 1. Historial registrado en TypeORM (requiere tabla migrations existente).
SELECT id, timestamp, name
FROM public.migrations
ORDER BY id ASC;

-- 2. Tablas y vistas actuales del esquema public.
SELECT table_name, table_type
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;

-- 3. Valores reales del ENUM de reservas.
SELECT t.typname, e.enumsortorder, e.enumlabel
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
  AND t.typname = 'inventory_reservations_status_enum'
ORDER BY e.enumsortorder;

-- 4. Existencia de las tablas principales, sin consultar datos personales.
SELECT to_regclass('public.districts') AS districts,
       to_regclass('public.categories') AS categories,
       to_regclass('public.products') AS products,
       to_regclass('public.orders') AS orders,
       to_regclass('public.inventory_reservations') AS reservations,
       to_regclass('public.customer_favorites') AS favorites;

-- 5. Restricciones e índices relevantes para reservas y favoritos.
SELECT conname, conrelid::regclass::text AS table_name, contype
FROM pg_constraint
WHERE conrelid IN (
  SELECT oid FROM pg_class
  WHERE relname IN ('inventory_reservations', 'customer_favorites')
)
ORDER BY table_name, conname;
