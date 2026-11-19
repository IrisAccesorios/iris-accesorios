# Auditoría del alcance de cambios (CRC del RAR original)

Se compararon los CRC32 de todos los archivos originalmente incluidos en el RAR con los extraídos y modificados. Se encontraron los siguientes archivos originales modificados:

- `src/module/customers/controllers/ecommerce-auth.controller.spec.ts`
- `src/module/customers/controllers/ecommerce-auth.controller.ts`
- `src/module/customers/customers.module.ts`
- `src/module/customers/customers.service.ts`
- `src/module/customers/entities/customer.entity.ts`
- `src/module/customers/strategies/customer-jwt.strategy.ts`

**Archivos originales cambiados fuera de `src/module/customers/`: 0**.

No se modificó ningún archivo de `src/module/auth`, `src/module/users`, módulo Equipo o módulos ERP; solo se reutiliza el provider `HashService` exportado por AuthModule.

Se agregaron nuevos archivos en `src/module/customers`, una migración incremental, scripts, pruebas y documentación. El `.env` original fue excluido del ZIP, no alterado dentro de tu RAR fuente.
