import { Client } from 'pg';
import * as dotenv from 'dotenv';
import * as path from 'path';

export interface CleanupOptions {
  dryRun: boolean;
  execute: boolean;
}

export interface CleanupSummary {
  mode: 'dry-run' | 'execute';
  counts: {
    products: number;
    inventories: number;
    inventoryDetails: number;
    orders: number;
    customers: number;
    users: number;
    roles: number;
  };
}

export const E2E_RECORD_CONDITIONS = {
  customers: `(email ILIKE '%@e2e.test' OR email ILIKE '%@e2e-test.com' OR email ILIKE 'e2e-%@test.com' OR full_name ILIKE '%(Fav E2E)%')`,
  users: `(username LIKE 'admin_e2e_%' OR email LIKE 'admin-e2e-%@test.com')`,
  roles: `(name = 'admin_e2e_role')`,
  products: `(commercial_name ILIKE '%E2E%' OR commercial_name ~ '^(Zapato Agotado|Zapato Reservado|Camisa Con Variantes) [0-9]{10,}$')`,
  inventories: `(product_name ILIKE '%E2E%' OR product_name ~ '^(Zapato Agotado|Zapato Reservado|Camisa Con Variantes) [0-9]{10,}$')`,
  inventoryDetails: `(sku LIKE 'SKU-E2E-%' OR sku LIKE 'POS-E2E-%')`,
  orders: `("orderNumber" LIKE 'E2E%')`,
};

export function parseCleanupArgs(argv: string[]): CleanupOptions {
  const hasExecute = argv.includes('--execute');
  const hasDryRun = argv.includes('--dry-run');
  const dryRun = hasDryRun || !hasExecute;
  return {
    dryRun,
    execute: !dryRun && hasExecute,
  };
}

export interface QueryExecutor {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
}

export async function runE2ECleanup(
  db: QueryExecutor,
  options: CleanupOptions,
): Promise<CleanupSummary> {
  const mode: 'dry-run' | 'execute' = options.dryRun ? 'dry-run' : 'execute';

  const countQuery = async (table: string, condition: string): Promise<number> => {
    const res = await db.query(
      `SELECT COUNT(*)::int AS total FROM ${table} WHERE ${condition}`,
    );
    return Number(res.rows?.[0]?.total ?? 0);
  };

  const counts = {
    products: await countQuery('products', E2E_RECORD_CONDITIONS.products),
    inventories: await countQuery('inventories', E2E_RECORD_CONDITIONS.inventories),
    inventoryDetails: await countQuery(
      'inventory_details',
      E2E_RECORD_CONDITIONS.inventoryDetails,
    ),
    orders: await countQuery('orders', E2E_RECORD_CONDITIONS.orders),
    customers: await countQuery('customers', E2E_RECORD_CONDITIONS.customers),
    users: await countQuery('users', E2E_RECORD_CONDITIONS.users),
    roles: await countQuery('roles', E2E_RECORD_CONDITIONS.roles),
  };

  if (options.dryRun || !options.execute) {
    return { mode: 'dry-run', counts };
  }

  await db.query('BEGIN');
  try {
    await db.query(
      `DELETE FROM inventory_reservations
       WHERE product_id IN (SELECT id FROM products WHERE ${E2E_RECORD_CONDITIONS.products})
          OR inventory_id IN (SELECT id FROM inventories WHERE ${E2E_RECORD_CONDITIONS.inventories})`,
    );
    await db.query(
      `DELETE FROM cart_items
       WHERE product_id IN (SELECT id FROM products WHERE ${E2E_RECORD_CONDITIONS.products})`,
    );
    await db.query(
      `DELETE FROM order_items
       WHERE "orderId" IN (SELECT id FROM orders WHERE ${E2E_RECORD_CONDITIONS.orders})
          OR "productId" IN (SELECT id FROM products WHERE ${E2E_RECORD_CONDITIONS.products})`,
    );
    await db.query(
      `DELETE FROM payments
       WHERE order_id IN (SELECT id FROM orders WHERE ${E2E_RECORD_CONDITIONS.orders})`,
    );
    await db.query(
      `DELETE FROM orders WHERE ${E2E_RECORD_CONDITIONS.orders}`,
    );
    await db.query(
      `UPDATE inventories SET product_id = NULL WHERE ${E2E_RECORD_CONDITIONS.inventories}`,
    );
    await db.query(
      `UPDATE products SET inventory_id = NULL WHERE ${E2E_RECORD_CONDITIONS.products}`,
    );
    await db.query(
      `DELETE FROM customer_favorites
       WHERE product_id IN (SELECT id FROM products WHERE ${E2E_RECORD_CONDITIONS.products})
          OR customer_id IN (SELECT id FROM customers WHERE ${E2E_RECORD_CONDITIONS.customers})`,
    );
    await db.query(
      `DELETE FROM product_variant_configs
       WHERE product_id IN (SELECT id FROM products WHERE ${E2E_RECORD_CONDITIONS.products})`,
    );
    await db.query(
      `DELETE FROM product_images
       WHERE product_id IN (SELECT id FROM products WHERE ${E2E_RECORD_CONDITIONS.products})`,
    );
    await db.query(
      `DELETE FROM product_tags
       WHERE product_id IN (SELECT id FROM products WHERE ${E2E_RECORD_CONDITIONS.products})`,
    );
    await db.query(
      `DELETE FROM products WHERE ${E2E_RECORD_CONDITIONS.products}`,
    );
    await db.query(
      `DELETE FROM inventory_details
       WHERE ${E2E_RECORD_CONDITIONS.inventoryDetails}
          OR inventory_id IN (SELECT id FROM inventories WHERE ${E2E_RECORD_CONDITIONS.inventories})`,
    );
    await db.query(
      `DELETE FROM inventories WHERE ${E2E_RECORD_CONDITIONS.inventories}`,
    );
    await db.query(
      `DELETE FROM customers WHERE ${E2E_RECORD_CONDITIONS.customers}`,
    );
    await db.query(
      `DELETE FROM user_module_permissions
       WHERE user_id IN (SELECT id FROM users WHERE ${E2E_RECORD_CONDITIONS.users})`,
    );
    await db.query(
      `DELETE FROM notifications
       WHERE user_id IN (SELECT id FROM users WHERE ${E2E_RECORD_CONDITIONS.users})`,
    );
    await db.query(`DELETE FROM users WHERE ${E2E_RECORD_CONDITIONS.users}`);
    await db.query(
      `DELETE FROM role_permissions
       WHERE role_id IN (SELECT id FROM roles WHERE ${E2E_RECORD_CONDITIONS.roles})`,
    );
    await db.query(`DELETE FROM roles WHERE ${E2E_RECORD_CONDITIONS.roles}`);

    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  }

  return { mode, counts };
}

async function main() {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  const options = parseCleanupArgs(process.argv.slice(2));

  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USERNAME || 'postgres',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || process.env.DB_DATABASE || 'tienda_db',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  });

  await client.connect();
  try {
    const summary = await runE2ECleanup(client, options);
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
