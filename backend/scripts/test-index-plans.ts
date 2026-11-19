import { Client } from 'pg';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.join(__dirname, '../.env') });

async function testIndexPlans() {
  const c = new Client({
    host: 'localhost',
    port: 5432,
    user: 'postgres',
    password: process.env.DB_PASSWORD || 'post20d95a46',
    database: process.env.DB_NAME || 'ecommerce_db',
  });
  await c.connect();

  console.log('=== FORZANDO ENABLE_SEQSCAN = OFF PARA DEMOSTRAR RUTAS DE ÍNDICE ===');
  await c.query('SET enable_seqscan = off;');

  const queries = [
    {
      name: 'Listado de Órdenes por Estado y Fecha',
      sql: 'EXPLAIN (ANALYZE, BUFFERS) SELECT id, "orderNumber", status, total_amount, created_at FROM orders WHERE status = \'NEW\' ORDER BY created_at DESC LIMIT 20;'
    },
    {
      name: 'Catálogo Activo de Productos',
      sql: 'EXPLAIN (ANALYZE, BUFFERS) SELECT id, commercial_name, sale_price, status, created_at FROM products WHERE deleted_at IS NULL AND is_published = true AND status = \'ACTIVE\' ORDER BY created_at DESC LIMIT 24;'
    },
    {
      name: 'Join de Items por Producto FK',
      sql: 'EXPLAIN (ANALYZE, BUFFERS) SELECT oi.id, oi.quantity, oi."unitPrice", p.commercial_name FROM order_items oi JOIN products p ON oi."productId" = p.id WHERE oi."productId" = \'00000000-0000-4000-a000-000000000002\';'
    },
    {
      name: 'Historial de Cambios de Pedido',
      sql: 'EXPLAIN (ANALYZE, BUFFERS) SELECT id, order_id, status_after, changed_at FROM order_status_history WHERE order_id = \'00000000-0000-4000-a000-000000000001\' ORDER BY changed_at DESC;'
    },
    {
      name: 'Dirección de Cliente por Defecto FK',
      sql: 'EXPLAIN (ANALYZE, BUFFERS) SELECT id, address_line, city FROM ecommerce_customer_addresses WHERE customer_id = \'00000000-0000-4000-a000-000000000001\' AND is_default = true;'
    }
  ];

  for (const q of queries) {
    console.log(`\n--------------------------------------------------`);
    console.log(`Consulta: ${q.name}`);
    console.log(`--------------------------------------------------`);
    const res = await c.query(q.sql);
    console.log(res.rows.map(r => r['QUERY PLAN']).join('\n'));
  }

  await c.end();
}

testIndexPlans().catch(console.error);
