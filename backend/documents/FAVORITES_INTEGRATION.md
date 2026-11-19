# Guía de Integración Frontend y Política de Stock: Módulo de Favoritos (BE-CUST-FAV)

**Versión del Contrato:** 2.1 (Actualizado: Noviembre 2026)  
**Alcance:** E-commerce Web, Aplicación Móvil y Dashboard de Cliente  
**Módulos Afectados:** `CustomerFavorites`, `Products`, `Inventory`  

---

## 1. Visión General y Regla de Oro de Integración

El módulo de Favoritos (`CustomerFavorite`) gestiona las preferencias comerciales de los clientes autenticados.

> [!IMPORTANT]
> ### REGLA DE ORO: EL FRONTEND NUNCA CALCULA STOCK EN PARALELO
> El equipo de Frontend **NUNCA** debe implementar algoritmos de stock en el cliente (como sumar `variants.reduce(...)`, comparar `stockTotal` contra umbrales o deducir si una talla está disponible).
> 
> El Backend es la **única fuente de verdad** y expone indicadores autoritativos y precalculados:
> - `product.inStock`: `boolean` — Habilita o deshabilita directamente los botones *"Comprar ahora"* y *"Añadir al carrito"*.
> - `product.availability`: `'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK'` — Determina los badges visuales en la tarjeta.
> - `product.isDeactivated`: `boolean` — Indica si el producto fue despublicado o pausado.
> - `product.availableInOtherBranches`: `boolean` — Notifica si el producto no tiene existencias en la sucursal seleccionada pero sí en otra sede física.
> - `product.availableSizes`: `string[]` — Listado de tallas con disponibilidad real para habilitar selectores.

---

## 2. Semántica Canónica de Disponibilidad y Estados

| Estado Comercial | `availability` | `inStock` | `isDeactivated` | `availableInOtherBranches` | Comportamiento UI Recomendado en Frontend |
|---|---|---|---|---|---|
| **Disponible Normal** | `'IN_STOCK'` | `true` | `false` | `false` | Badge verde "En Stock". Botón de compra habilitado. |
| **Pocas Unidades** | `'LOW_STOCK'` | `true` | `false` | `false` | Badge ámbar "Últimas unidades". Botón de compra habilitado. |
| **Agotado Físico** | `'OUT_OF_STOCK'` | `false` | `false` | `false` | Badge gris "Agotado". Botón de compra deshabilitado. |
| **Totalmente Reservado** | `'OUT_OF_STOCK'` | `false` | `false` | `false` | Badge gris "Agotado temporalmente". Botón deshabilitado. (Stock comprometido en reservas). |
| **Disponible en Otra Sede** | `'OUT_OF_STOCK'` | `false` | `false` | `true` | Badge "Disponible en otra sucursal". Invitar al usuario a cambiar de sucursal. |
| **Desactivado / Pausado** | `'OUT_OF_STOCK'` | `false` | `true` | `false` | Badge rojo "No disponible". Botón deshabilitado. Permitir eliminar de favoritos sin error. |

---

## 3. Contexto de Sucursales y Selector de Sede

El módulo de favoritos es sensible al contexto geográfico y de sucursales:

1. **Consulta Global Consolidada (Por defecto):**
   - Si no se especifica `branchId` (o header `x-branch-id`), el backend consolida las existencias de toda la red comercial de sucursales activas.
2. **Consulta Acotada a Sucursal:**
   - Se puede enviar el parámetro en el Query String `?branchId=<UUID>` o en el Header HTTP `x-branch-id: <UUID>`.
   - Si la sucursal posee stock, se refleja en `inStock = true`.
   - Si la sucursal **no** posee existencias pero otra sede física sí, el producto marca `inStock = false`, `availability = 'OUT_OF_STOCK'` y `availableInOtherBranches = true`. Adicionalmente, las variantes con existencias en otra sede marcan `variant.availableInOtherBranches = true`.
3. **Sucursal Predeterminada (`branchId = default`):**
   - Si el cliente solicita `?branchId=default`, el backend resuelve automáticamente la sede asociada a la dirección de entrega predeterminada del cliente o la sucursal principal activa.

---

## 4. Estrategia de Paginación y Campos Deprecados

Para colecciones grandes y listas de favoritos sometidas a cambios concurrentes (altas y bajas en tiempo real), la paginación por offset tradicional genera inconsistencias (elementos repetidos u omitidos al avanzar páginas).

### 4.1 Keyset Cursor Pagination (Recomendada)
- Parámetros de consulta:
  - `limit`: Cantidad de elementos (default: 10, max: 500).
  - `cursor`: Token Base64URL opaco devuelto en `nextCursor`.
- Respuesta:
  - `hasNext`: `boolean` (indica si hay más elementos).
  - `nextCursor`: `string | null` (cursor para la siguiente página).

### 4.2 Matriz de Deprecación de Campos (Estrategia SemVer)

| Campo DTO | Estado | Estrategia de Migración |
|---|---|---|
| `query.page` | **DEPRECATED** | Usar `query.cursor` para paginación determinista $O(1)$ sin drift. Se mantiene por retrocompatibilidad. |
| `response.page` | **DEPRECATED** | Usar navegación por cursor. |
| `response.totalPages` | **DEPRECATED** | Usar `response.hasNext` para scroll infinito o paginadores modernos. |
| `product.commercialName` | **SUPPORTED** | Se mantiene con paridad total con el alias `product.name`. |

---

## 5. Minimización de Datos y Whitelist Estricta (BE-FIX-FAV-10)

Por motivos de seguridad, auditoría y cumplimiento de privacidad, los endpoints de favoritos implementan una **Whitelist Estricta** en `FavoriteProductSummaryDto`:

- **Atributos Públicos Permitidos:** `id`, `name`, `commercialName`, `slug`, `description`, `brand`, `gender`, `category`, `categoryName`, `salePrice`, `effectivePrice`, `finalPrice`, `discount`, `imageUrl`, `primaryImage`, `images`, `hasDiscount`, `stockTotal`, `inStock`, `availability`, `availableSizes`, `isDeactivated`, `availableInOtherBranches`, `variants`.
- **Atributos Excluidos Expresamente (Purga de ORM):**
  - Costos de compra: `unitCost`, `cost`, `margin`.
  - Proveedores y compras: `supplier`, `supplierId`, `purchase`, `purchaseId`, `purchaseItem`.
  - Metadatos de auditoría: `createdById`, `updatedById`, `deletedAt`, `pauseReason`.

---

## 6. Contrato de Endpoints REST

Todos los endpoints privados requieren el encabezado:
```http
Authorization: Bearer <CUSTOMER_JWT_ACCESS_TOKEN>
```

### 6.1 `GET /api/v1/customers/me/favorites` — Listar Favoritos Paginados

#### Parámetros de Consulta (Query Params):
- `limit` (opcional, entero, min 1, max 500, default 10).
- `cursor` (opcional, string Base64URL para Keyset Pagination).
- `branchId` (opcional, UUID v4 o `'default'`).
- `filterUnavailable` (opcional, boolean, default false). Si es `true`, excluye productos desactivados.

#### Ejemplo de Respuesta `200 OK`:
```json
{
  "success": true,
  "data": {
    "items": [
      {
        "favoriteId": "f1010101-aaaa-bbbb-cccc-000000000001",
        "createdAt": "2026-11-02T10:00:00.000Z",
        "product": {
          "id": "p2020202-aaaa-bbbb-cccc-000000000002",
          "name": "Camisa Oxford Slim Fit",
          "commercialName": "Camisa Oxford Slim Fit",
          "slug": "camisa-oxford-slim-fit",
          "description": "Camisa 100% algodón",
          "brand": "OxfordStyle",
          "gender": "MASCULINO",
          "category": {
            "id": 5,
            "name": "Camisas",
            "slug": "camisas"
          },
          "salePrice": "45.00",
          "effectivePrice": "36.00",
          "finalPrice": "36.00",
          "discount": {
            "percentage": 20,
            "isActive": true
          },
          "imageUrl": "http://localhost:3000/uploads/products/oxford.webp",
          "primaryImage": "http://localhost:3000/uploads/products/oxford.webp",
          "hasDiscount": true,
          "stockTotal": 12,
          "inStock": true,
          "availability": "IN_STOCK",
          "isPublished": true,
          "isDeactivated": false,
          "availableInOtherBranches": false,
          "availableSizes": ["M", "L"],
          "variants": [
            {
              "id": "v3030303-aaaa-bbbb-cccc-000000000003",
              "sku": "SKU-OXF-M-BLU",
              "size": "M",
              "color": "#0000FF",
              "stock": 8,
              "stockStatus": "IN_STOCK",
              "availableInOtherBranches": false
            },
            {
              "id": "v3030303-aaaa-bbbb-cccc-000000000004",
              "sku": "SKU-OXF-L-BLU",
              "size": "L",
              "color": "#0000FF",
              "stock": 4,
              "stockStatus": "LOW_STOCK",
              "availableInOtherBranches": false
            }
          ]
        }
      }
    ],
    "total": 1,
    "limit": 10,
    "hasNext": false,
    "nextCursor": null
  }
}
```

---

### 6.2 `POST /api/v1/customers/me/favorites` — Agregar a Favoritos (Idempotente)

Permite registrar un producto en la lista. Si el producto ya se encontraba registrado, responde exitosamente de forma idempotente con el mismo `favoriteId` sin arrojar errores ni duplicar filas.

#### Body:
```json
{
  "productId": "p2020202-aaaa-bbbb-cccc-000000000002",
  "branchId": "b1111111-2222-3333-4444-555555555555"
}
```

#### Ejemplo de Respuesta `201 Created`:
```json
{
  "success": true,
  "data": {
    "favoriteId": "f1010101-aaaa-bbbb-cccc-000000000001",
    "createdAt": "2026-11-02T10:00:00.000Z",
    "product": {
      "id": "p2020202-aaaa-bbbb-cccc-000000000002",
      "name": "Camisa Oxford Slim Fit",
      "inStock": true,
      "availability": "IN_STOCK",
      "stockTotal": 12,
      "salePrice": "45.00",
      "effectivePrice": "36.00"
    }
  }
}
```

---

### 6.3 `GET /api/v1/customers/me/favorites/:productId/status` — Estado de Corazón Global

Retorna rápidamente si el producto está en la lista del usuario actual y el total agregado de clientes que lo marcaron como favorito.

#### Ejemplo de Respuesta `200 OK`:
```json
{
  "success": true,
  "data": {
    "productId": "p2020202-aaaa-bbbb-cccc-000000000002",
    "isFavorite": true,
    "favoritesCount": 42
  }
}
```

---

### 6.4 `GET /api/v1/customers/me/favorites/products/:productId/count` — Contador Consistente

Retorna el recuento único y consistente derivado directamente de la base de datos sin divergencias causadas por contadores almacenados.

#### Ejemplo de Respuesta `200 OK`:
```json
{
  "success": true,
  "data": {
    "productId": "p2020202-aaaa-bbbb-cccc-000000000002",
    "favoritesCount": 42
  }
}
```

---

### 6.5 `DELETE /api/v1/customers/me/favorites/:productId` — Eliminar Favorito Individual

Acepta tanto el `productId` como el `favoriteId`. Protegido contra ataques IDOR (un cliente nunca puede eliminar el favorito de otro cliente).

#### Ejemplo de Respuesta `200 OK`:
```json
{
  "success": true,
  "message": "Producto eliminado de favoritos correctamente"
}
```

---

### 6.6 `DELETE /api/v1/customers/me/favorites` — Vaciar Todos los Favoritos

Elimina masivamente todas las preferencias del cliente autenticado.

#### Ejemplo de Respuesta `200 OK`:
```json
{
  "success": true,
  "message": "Todos los favoritos han sido eliminados correctamente",
  "data": {
    "deletedCount": 3
  }
}
```

---

## 7. Catálogo Estándar de Errores

Las respuestas de error siguen el estándar de la plataforma:

```json
{
  "success": false,
  "error": {
    "code": "FAVORITE_NOT_FOUND",
    "message": "El producto o favorito no se encuentra en su lista de favoritos"
  },
  "timestamp": "2026-11-02T10:05:00.000Z"
}
```

| Código HTTP | `error.code` | Causa | Acción Recomendada Frontend |
|---|---|---|---|
| **400 Bad Request** | `VALIDATION_ERROR` | El `productId` o `branchId` no es un UUID v4 válido. | Validar formato antes de enviar. |
| **400 Bad Request** | `INVALID_CURSOR` | El cursor Base64URL está corrupto o malformado. | Descartar cursor y reiniciar desde la primera página. |
| **401 Unauthorized** | `UNAUTHORIZED` | Token ausente o firma inválida. | Redirigir a login modal o pantalla de autenticación. |
| **401 Unauthorized** | `TOKEN_EXPIRED` | El token JWT expiró. | Solicitar refresh token silencioso (`POST /auth/refresh`). |
| **404 Not Found** | `PRODUCT_NOT_FOUND` | El producto a agregar no existe o fue eliminado permanentemente. | Mostrar mensaje de aviso y recargar catálogo. |
| **404 Not Found** | `FAVORITE_NOT_FOUND` | Se intentó eliminar un favorito inexistente o que pertenece a otro cliente. | Sincronizar estado local (desactivar corazón). |
| **404 Not Found** | `BRANCH_NOT_FOUND` | El `branchId` enviado no existe o está inactivo. | Restablecer selector a sucursal predeterminada. |

---

## 8. Matriz de Compatibilidad de Componentes Frontend

| Componente | Responsabilidad | Propiedades Críticas Consumidas | Lógica Prohibida en Frontend |
|---|---|---|---|
| `FavoriteHeartButton` | Toggle de alta/baja de favorito | `isFavorite`, `favoritesCount` | No asumir estados optimistas permanentes; reconciliar con la respuesta del servidor. |
| `FavoritesGrid` | Grilla paginada de favoritos | `items`, `hasNext`, `nextCursor` | No paginar por número de página; usar `nextCursor` para cargar más items. |
| `FavoriteCard` | Tarjeta individual de producto | `product.inStock`, `product.availability`, `product.isDeactivated` | **No recalcular stock sumando variantes.** Usar `product.inStock`. |
| `BranchSelectorModal` | Selector de sucursal de preferencia | `selectedBranchId`, `availableInOtherBranches` | No sumar existencias de sucursales ajenas de forma engañosa. |
| `BuyNowVariantModal` | Modal de compra desde favoritos | `product.availableSizes`, `variant.stockStatus` | No permitir seleccionar tallas que no figuren en `availableSizes`. |
