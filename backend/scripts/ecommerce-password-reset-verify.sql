-- Consultas exclusivamente de lectura. Aplicar sobre rama Neon de PRUEBA.
SELECT column_name, data_type, column_default, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'customers' AND column_name = 'credential_version';
SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
 AND table_name IN ('customer_password_reset_challenges', 'customer_password_reset_rate_limits', 'password_reset_tokens');
SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'
 AND tablename IN ('customer_password_reset_challenges','customer_password_reset_rate_limits') ORDER BY indexname;
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint WHERE conrelid IN ('public.customer_password_reset_challenges'::regclass,'public.customer_password_reset_rate_limits'::regclass)
ORDER BY conname;
-- Nunca modifica tablas de usuarios administrativos.
