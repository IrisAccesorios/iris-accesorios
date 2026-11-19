-- Solo lectura. No rellenar unit_cost_snapshot usando costos actuales.
-- Ecommerce: identificar ventas aprobadas con costos históricos faltantes.
SELECT o.id AS order_id, oi.id AS order_item_id, oi."productId" AS product_id,
       oi.quantity, oi.unit_cost_snapshot, p.approved_at
FROM order_items oi
JOIN orders o ON o.id = oi."orderId"
JOIN payments p ON p.order_id = o.id
WHERE oi.kind = 'PRODUCT' AND oi.unit_cost_snapshot IS NULL
  AND p.status = 'APPROVED'
ORDER BY p.approved_at DESC;

-- POS: comprobar snapshots de nuevas ventas, sin inferir costos históricos inexistentes.
SELECT s.id AS sale_id, sd.id AS sale_detail_id, sd.product_id,
       sd.quantity, sd.unit_cost_snapshot, s.created_at
FROM sale_details sd
JOIN sales s ON s.id = sd.sale_id
WHERE sd.item_type = 'PRODUCT' AND sd.unit_cost_snapshot IS NULL
ORDER BY s.created_at DESC;
