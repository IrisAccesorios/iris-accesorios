import { Module } from '@nestjs/common';

/**
 * Módulo de compatibilidad para las dependencias opcionales de Auth y Users.
 *
 * No registra un transportador de correo para el ERP: las dependencias de
 * MailService son @Optional() y deben permanecer ausentes hasta que se
 * implemente explícitamente un proveedor para ese ámbito.
 * El servicio de recuperación de contraseña del e-commerce se mantiene
 * independiente en src/module/customers/password-reset/.
 */
@Module({})
export class MailModule {}
