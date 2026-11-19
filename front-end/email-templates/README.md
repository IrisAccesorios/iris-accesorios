# Plantillas de correos transaccionales

TS-58, criterios 1 y 2. Cada HTML es autónomo y comparte la misma estructura de encabezado, contenido y pie. Usa tablas de presentación, estilos en línea y un ancho fluido de hasta 600 px.

## Contrato de datos propuesto

Los nombres de los marcadores se deben confirmar con backend. Los valores de texto se deben escapar al interpolarlos en HTML. Validar que la URL del logo sea HTTPS y accesible desde los clientes de correo, y escapar el valor para el atributo HTML.

| Variable | Tipo | Obligatoria | Plantilla |
| --- | --- | --- | --- |
| `Nombre_Tienda` | Cadena | Sí | Todas |
| `Url_Logo` | Cadena con URL absoluta HTTPS | Sí | Todas |
| `Anio` | Entero de cuatro dígitos | Sí | Todas |
| `Nombre_Cliente` | Cadena | Sí | Bienvenida |
| `Codigo_OTP` | Cadena de seis dígitos | Sí | Recuperación. Conservar ceros iniciales. |
| `Numero_Pedido` | Cadena | Sí | Confirmación de orden y actualización de envío |
| `Total_Orden` | Cadena con importe y moneda formateados | Sí | Confirmación de orden |
| `Estado_Envio` | Cadena con la etiqueta visible del estado | Sí | Actualización de envío |

## Ejemplos para previsualizar

Usar los valores comunes y los de la plantilla correspondiente. Copiar el HTML a un archivo temporal, sustituir sus marcadores y abrir la copia en el navegador. Para revisar el logo con la marca, sustituir la URL de ejemplo por la de un logo de prueba.

| Variables comunes | Valor ficticio |
| --- | --- |
| `Nombre_Tienda` | Tienda de demostración |
| `Url_Logo` | `https://placehold.co/320x96/png?text=Tienda+demo` |
| `Anio` | 2026 |

| Archivo | Valores ficticios |
| --- | --- |
| `bienvenida.html` | `Nombre_Cliente` = Ana María de los Ángeles Hernández de Valdivieso |
| `recuperacion-otp.html` | `Codigo_OTP` = `000047` |
| `confirmacion-orden.html` | `Numero_Pedido` = `WD-1042`, `Total_Orden` = `USD 84.90` |
| `actualizacion-envio.html` | `Numero_Pedido` = `WD-1042`, `Estado_Envio` = Tu pedido va en camino y está programado para entregarse en la próxima jornada de reparto |

Para revisar la vista móvil, abrir cada copia a 320 px y comprobar que el logo conserve su proporción y que el texto se ajuste al ancho disponible. El correo OTP deja el código como texto seleccionable. La plantilla prescinde de un plazo fijo de expiración.
