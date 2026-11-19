-- Mantenimiento MANUAL OPCIONAL. Ejecutar SOLO después de backup en staging.
-- No borra clientes, sesiones, contraseñas ni tablas del ERP.
BEGIN;
DELETE FROM customer_password_reset_rate_limits WHERE expires_at < now() - interval '24 hours';
DELETE FROM customer_password_reset_challenges
WHERE created_at < now() - interval '30 days'
  AND (consumed_at IS NOT NULL OR revoked_at IS NOT NULL OR expires_at < now());
COMMIT;
