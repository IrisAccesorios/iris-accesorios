import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * DELIMITACIÓN DE ALCANCE Y ARQUITECTURA (Subtareas 14, 19 y 20):
 *
 * 1. Proyección mínima optimizada: Este DTO contiene exclusivamente las propiedades indispensables
 *    para renderizar la tarjeta de producto en los componentes Showcase de la página de inicio
 *    (Home), previniendo overfetching y reduciendo la carga de red en el cliente.
 *
 * 2. Respuestas vacías (Subtarea 14): Si no existen productos que cumplan las condiciones del algoritmo
 *    (ej. catálogo nuevo sin ventas registradas o sin ofertas activas), los endpoints deben responder
 *    siempre HTTP 200 con un arreglo vacío `[]` dentro del envelope estándar, evitando errores 404 o excepciones
 *    que quiebren la renderización del storefront.
 *
 * 3. Naturaleza algorítmica: No existen tablas CMS para estas colecciones ni CRUDs administrativos.
 *    La información se calcula dinámicamente o se consume desde los dominios de Catálogo y Pedidos.
 *
 * 4. La sección "¿Por qué elegirnos?" (US-42) no cuenta con DTO ni endpoint backend al ser contenido
 *    estático frontend.
 */
export class HomeProductCardResponseDto {
  @ApiProperty({
    description: 'Identificador único (UUID) del producto',
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  })
  id!: string;

  @ApiProperty({
    description: 'Nombre comercial del producto',
    example: 'Laptop Profesional UltraSlim 15"',
  })
  name!: string;

  @ApiProperty({
    description: 'Slug amigable para URLs amigables del storefront',
    example: 'laptop-profesional-ultraslim-15',
  })
  slug!: string;

  @ApiProperty({
    description: 'Precio final de venta al público en la moneda activa',
    example: 1299.99,
  })
  price!: number;

  @ApiPropertyOptional({
    description:
      'Precio de lista original antes de descuento (null si el producto no tiene oferta activa)',
    example: 1599.99,
    nullable: true,
  })
  originalPrice!: number | null;

  @ApiPropertyOptional({
    description:
      'Porcentaje de descuento aplicado (null si el producto no cuenta con descuento activo)',
    example: 18,
    nullable: true,
  })
  discountPercentage!: number | null;

  @ApiPropertyOptional({
    description:
      'URL de la imagen principal representativa del producto optimizada para el grid',
    example: 'https://cdn.enterprise.com/media/products/laptop-ultraslim.webp',
    nullable: true,
  })
  mainImageUrl!: string | null;

  @ApiPropertyOptional({
    description:
      'Insignia o etiqueta comercial distintiva para destacar la tarjeta (ej. "MÁS VENDIDO", "NUEVO", "-20%")',
    example: 'MÁS VENDIDO',
    nullable: true,
  })
  badge!: string | null;
}

/**
 * Envelope estandarizado para la respuesta de las vitrinas de productos de Home.
 * Garantiza consistencia con la arquitectura de respuestas de la API institucional.
 */
export class HomeProductCardEnvelopeDto<T = HomeProductCardResponseDto[]> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({
    description:
      'Lista de tarjetas de productos o arreglo vacío si no hay coincidencias',
    type: [HomeProductCardResponseDto],
  })
  data!: T;

  @ApiProperty({ example: '2026-09-25T18:30:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): HomeProductCardEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
