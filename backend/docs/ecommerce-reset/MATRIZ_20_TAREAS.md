# Matriz de 20 tareas · BE-AUTH/MAIL · SOLO E-COMMERCE

Base: PDF de 28 páginas entregado; comprobación de rutas sobre el código fuente extraído de RAR.

**IMPORTANTE:** La implementación de código no prueba que los 20 work items estén cerrados en Azure, ni que se haya desplegado y verificado todo en Neon/Render. La matriz separa código de comprobaciones externas.

## BE-AUTH/MAIL - 01: Auditoría del Auth de clientes y delimitación estricta del e-commerce
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `customers.module.ts; customers.service.ts; entities/customer.entity.ts; strategies/customer-jwt.strategy.ts`
- Estado verificable: Auditoría de código realizada: aislamiento de archivos.

## BE-AUTH/MAIL - 02: Diseño funcional del flujo OTP, estados y contratos HTTP
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `controllers/ecommerce-auth.controller.ts; dto/*ecommerce*password*.dto.ts; docs/ecommerce-reset/README.md`
- Estado verificable: Contrato codificado y documentado.

## BE-AUTH/MAIL - 03: Modelo TypeORM exclusivo de desafíos de recuperación de Customer
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `entities/customer-password-reset-challenge.entity.ts`
- Estado verificable: Código incorporado; requiere validación con dependencias y PostgreSQL.

## BE-AUTH/MAIL - 04: Migración incremental PostgreSQL y validación segura en Neon
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `src/database/migrations/1795200000004-AddEcommerceCustomerPasswordReset.ts; scripts/ecommerce-password-reset-verify.sql`
- Estado verificable: Migración escrita; no aplicada a Neon.

## BE-AUTH/MAIL - 05: Configuración aislada de Resend y secretos para correo OTP de pruebas
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/password-reset-mail.service.ts; .env.example`
- Estado verificable: Configuración preparada; secreto/cuenta real pendientes.

## BE-AUTH/MAIL - 06: Servicio de transporte OTP con Resend, errores tipados y mocks
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/password-reset-mail.service.ts; password-reset/password-reset-mail.service.spec.ts`
- Estado verificable: Transporte real Resend por HTTPS y fake; suite escrita, no ejecutada.

## BE-AUTH/MAIL - 07: Correo de confirmación con código OTP en HTML y texto plano
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/customer-reset-otp.template.ts; password-reset/password-reset-crypto.service.spec.ts`
- Estado verificable: Plantillas HTML/text implementadas; recepción visual externa pendiente.

## BE-AUTH/MAIL - 08: Generación criptográfica de OTP y comparación protegida
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/password-reset-crypto.service.ts; password-reset/password-reset-crypto.service.spec.ts`
- Estado verificable: Código incorporado; requiere validación con dependencias y PostgreSQL.

## BE-AUTH/MAIL - 09: Emisión persistente, reenvío y revocación transaccional del OTP
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/customer-password-reset.service.ts`
- Estado verificable: Código incorporado; requiere validación con dependencias y PostgreSQL.

## BE-AUTH/MAIL - 10: Endpoint POST forgot-password para solicitar código por correo
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `controllers/ecommerce-auth.controller.ts; password-reset/customer-password-reset.service.ts`
- Estado verificable: Código incorporado; requiere validación con dependencias y PostgreSQL.

## BE-AUTH/MAIL - 11: Garantía de entrega controlada y manejo de fallos de Resend
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/password-reset-mail.service.ts; password-reset/customer-password-reset.service.ts`
- Estado verificable: Fallas clasificadas en código; recepción real pendiente.

## BE-AUTH/MAIL - 12: Endpoint POST verify-reset-code y control de cinco intentos
- US: **US-55** · Perímetro: Customer/e-commerce
- Archivos: `controllers/ecommerce-auth.controller.ts; dto/verify-ecommerce-reset-code.dto.ts; password-reset/customer-password-reset.service.ts`
- Estado verificable: Código incorporado; requiere validación con dependencias y PostgreSQL.

## BE-AUTH/MAIL - 13: Autorización temporal resetAuthorization de 256 bits y uso único
- US: **US-55** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/password-reset-crypto.service.ts; password-reset/customer-password-reset.service.ts`
- Estado verificable: Código incorporado; requiere validación con dependencias y PostgreSQL.

## BE-AUTH/MAIL - 14: Endpoint POST reset-password y validación de nueva contraseña
- US: **US-56** · Perímetro: Customer/e-commerce
- Archivos: `dto/reset-ecommerce-password.dto.ts; controllers/ecommerce-auth.controller.ts`
- Estado verificable: Código incorporado; requiere validación con dependencias y PostgreSQL.

## BE-AUTH/MAIL - 15: Cambio de hash de contraseña y consumo atómico del grant
- US: **US-56** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/customer-password-reset.service.ts; services/hash.service.ts (reutilizado, no editado)`
- Estado verificable: Código incorporado; requiere validación con dependencias y PostgreSQL.

## BE-AUTH/MAIL - 16: Revocación de sesiones y JWT de clientes después del reset
- US: **US-56** · Perímetro: Customer/e-commerce
- Archivos: `entities/customer.entity.ts; strategies/customer-jwt.strategy.ts; customers.service.ts; controllers/ecommerce-auth.controller.ts`
- Estado verificable: Código incorporado; requiere validación con dependencias y PostgreSQL.

## BE-AUTH/MAIL - 17: Rate limiting, anti-enumeración y protección frente a abuso
- US: **US-54** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/password-reset-limiter.service.ts; src/database/migrations/1795200000004-AddEcommerceCustomerPasswordReset.ts`
- Estado verificable: Limitador SQL diseñado para múltiples instancias; pruebas de carga reales pendientes.

## BE-AUTH/MAIL - 18: Observabilidad segura, Swagger y contrato de integración frontend
- US: **US-55** · Perímetro: Customer/e-commerce
- Archivos: `controllers/ecommerce-auth.controller.ts; docs/ecommerce-reset/README.md`
- Estado verificable: Swagger/cabeceras implementados; revisión en despliegue pendiente.

## BE-AUTH/MAIL - 19: Pruebas automatizadas unitarias, E2E y seguridad en PostgreSQL
- US: **US-55** · Perímetro: Customer/e-commerce
- Archivos: `password-reset/*.spec.ts; docs/ecommerce-reset/PRUEBAS_QA_Y_OPERACION.md`
- Estado verificable: Pruebas unitarias incluidas, no ejecutadas; E2E PostgreSQL real pendientes.

## BE-AUTH/MAIL - 20: Integración, QA, despliegue de pruebas y cierre de 20 tareas Azure DevOps
- US: **US-56** · Perímetro: Customer/e-commerce
- Archivos: `docs/ecommerce-reset/README.md; docs/ecommerce-reset/PRUEBAS_QA_Y_OPERACION.md; scripts/ecommerce-password-reset-verify.sql`
- Estado verificable: Guías y checklist QA incluidos; staging/Render/Neon/Azure DevOps NO ejecutados.

## Fuera de alcance confirmado
`src/module/auth/**`, `src/module/users/**`, tablas `users` y `password_reset_tokens`, módulo Equipo; no se ejecutan acciones de Azure DevOps, Render ni Neon sin credenciales y permisos propios.