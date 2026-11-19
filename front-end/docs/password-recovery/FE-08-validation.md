# TASK 1338 / US-54 — FE-08: pruebas y entrega

- Fecha local: 2026-11-17, America/El_Salvador.
- Rama: `feature/fe-olvido-contrasena`.
- Commit validado: `7560275db13f1740c534c07d1f3588e710b385d4`.
- Estado inicial: árbol limpio y sin conflictos.
- Evidencia HTTP: [FE-08-http-results.json](./FE-08-http-results.json).
- Ventana de la captura HTTP: 2026-11-17 21:47:35–21:49:28, UTC−06:00.
- Cambios de esta tarea: únicamente este reporte y el JSON de evidencias. Sin cambios de código, Backend, credenciales o configuración persistente. Sin commit ni push.

## A. Flujo

| Tramo | Evidencia | Resultado y alcance |
|---|---|---|
| `/login` → recuperación | GET real y HTML | Login responde 200 y publica el enlace «¿Olvidaste la contraseña?» con destino `/recuperar-contrasena`. El clic en navegador queda pendiente. |
| `/recuperar-contrasena` | GET real y HTML | Responde 200; incluye Identificación y el header/footer del storefront. |
| Identificación → Verificación | Servicio y hook existentes con HTTP real | Solicitud 200, correo normalizado y conservado, mensaje genérico, paso 2 y contador en 60. |
| Verificación | HTTP real y pruebas contractuales | El ambiente responde 503; se conserva el paso 2. El éxito que guarda autorización/vigencia y abre paso 3 está aprobado mediante tests contractuales. |
| Nueva contraseña | Componentes y tests; error HTTP real | Política y errores aprobados en tests. El reset 503 fue comprobado por HTTP, preparando el paso 3 con un fixture contractual sin autorización válida. |
| Modal | Tests de hook y componentes | Solo aparece tras una respuesta satisfactoria y válida del servidor; mensaje «¡Contraseña actualizada con éxito!». |
| Regreso a `/login` | Tests con reloj controlado | No redirige a los 2999 ms; redirige una sola vez a los 3000 ms. Desmontar/reiniciar cancela el timeout. |

El layout de login omite intencionalmente el header/footer general; recuperación usa el layout del storefront. Su presencia se comprobó en HTML y en código, no su apariencia visual.

## B. Escenarios aprobados

Métodos: **HTTP** = petición a servicios locales reales; **hook nativo** = hook existente ejecutado en memoria con temporizadores nativos, sin navegador; **tests** = suite contractual/de componentes existente; **código** = inspección estática. Ninguno de estos métodos se presenta como una captura visual.

| ID | Escenario comprobado | Método |
|---|---|---|
| B01 | Login y recuperación responden 200; el enlace publicado apunta a la ruta correcta. | HTTP/HTML |
| B02 | Correo vacío: «Ingresa tu correo», sin petición HTTP. | Hook nativo, tests |
| B03 | Correo inválido: «Ingresa un correo válido», sin petición HTTP. | Hook nativo, tests |
| B04 | Espacios externos del correo eliminados; correo válido y plus addressing conservados. | HTTP, hook nativo, tests |
| B05 | Solicitud POST relativa con body de correo; respuesta 200 y mensaje neutro sin revelar existencia de cuenta. | HTTP, tests |
| B06 | Solicitud exitosa conserva correo, abre Verificación e inicia 60. | HTTP, hook nativo |
| B07 | Loading deshabilita envío y evita dos solicitudes iniciales. | HTTP, markup, tests |
| B08 | OTP incompleto no habilita Verificar ni produce verificación HTTP. | Tests |
| B09 | Se renderizan exactamente seis inputs de un dígito; letras rechazadas y pegado distribuido conservando cero inicial. | Tests |
| B10 | Escribir mueve el foco al siguiente input; Backspace limpia casilla ocupada o solicita foco en la anterior si está vacía. | Tests de handlers y referencias de foco |
| B11 | Editar un dígito limpia el error anterior. | Hook nativo, tests |
| B12 | Verify envía correo y código como string, sin convertir ni eliminar ceros iniciales. | HTTP, tests |
| B13 | 401 INVALID_RESET_CODE conserva correo/código y muestra «El código no es válido o ha expirado». | Tests |
| B14 | Verify 400/429/503/red/5xx conserva paso 2 y código; termina loading y permite reintentar. | Tests; 503 HTTP y fallo de transporte controlado |
| B15 | Verify real 503 no crea autorización ni abre paso 3. | HTTP, hook nativo |
| B16 | Solo respuesta válida con success verdadero, autorización opaca y vigencia válida habilita paso 3. Respuestas incompletas o malformadas no autorizan el avance. | Tests |
| B17 | Verificación simultánea y carreras entre verify/resend bloqueadas. | Tests |
| B18 | Contador completo de 60 a 0, 61 valores observados, en 60432 ms y máximo un temporizador del hook. | Hook nativo |
| B19 | Reenvío bloqueado por encima de cero y habilitado en cero. | Hook nativo, markup, tests |
| B20 | Reenvío POST real usa la misma ruta/correo, recibe 200, limpia OTP y reinicia 60. | HTTP, hook nativo |
| B21 | Loading de reenvío bloquea duplicados; errores conservan estado y permiten reintento. | HTTP, hook nativo, tests |
| B22 | Cambiar correo vuelve a Identificación con correo, OTP, mensajes, errores, grant y vigencia vacíos; detiene timer. | Hook nativo, tests |
| B23 | Volver/desmontar detiene timers; se abortan peticiones y se ignoran respuestas antiguas, incluidas las de otro correo. | Tests |
| B24 | Fallo de red no pierde estado, termina loading, muestra aviso seguro y permite reintentar sin avance indebido. | Fallos de transporte controlados y tests |
| B25 | Contraseña: mínimo 8, máximo 100; extremos aceptados y longitudes fuera de rango rechazadas. | Tests |
| B26 | Requiere mayúscula, minúscula, número y símbolo de forma independiente. Número solo o símbolo solo no bastan. | Tests |
| B27 | Confirmación exacta, sensible a mayúsculas y espacios; ninguna contraseña se recorta antes de enviarla. | Tests; payload de reset HTTP |
| B28 | Contraseñas distintas deshabilitan Actualizar, marcan confirmación y vinculan su error por aria-describedby. | Tests de componentes |
| B29 | Sin autorización no se puede enviar reset; solo se utiliza el valor en memoria procedente de FE-06. | Tests |
| B30 | Reset POST relativo contiene exactamente resetAuthorization, newPassword y confirmPassword. | HTTP, tests |
| B31 | Doble submit de reset genera una petición; loading bloquea inputs/botón y un callback anterior no reutiliza el grant tras éxito. | Tests |
| B32 | 400 PASSWORD_CONFIRMATION_MISMATCH mantiene paso 3, campos y grant; marca confirmación y permite corregir. | Tests |
| B33 | 401 INVALID_RESET_AUTHORIZATION limpia passwords, grant y vigencia; conserva correo, vuelve a Identificación y permite otro código. | Tests |
| B34 | Reset 400 VALIDATION_ERROR/429/503/red/5xx mantiene formulario y grant, termina loading y permite reintentar. | Tests; 503 HTTP real |
| B35 | Reset real 503 no abre modal ni crea timeout/redirección. | HTTP, preparación contractual del paso 3 |
| B36 | Éxito válido limpia passwords, autorización, vigencia y errores antes del modal. Una respuesta 2xx inválida no muestra éxito. | Tests |
| B37 | Modal con texto correcto, semántica de diálogo y cierre controlado; no aparece antes de confirmación. | Tests de componentes |
| B38 | Redirección únicamente a /login a los 3000 ms; nunca antes y solo una vez. Rerender/cierre del modal no reinicia el tiempo. | Tests con fake timers |
| B39 | Unmount/reinicio limpia timeout; una respuesta tardía de reset no abre modal ni redirige. | Tests |
| B40 | Autorización temporal solo en estado del hook; limpieza al cambiar correo, volver, reiniciar, invalidación y éxito. | Tests, código |
| B41 | 401 de forgot/verify/reset públicos no dispara refresh; endpoints autenticados mantienen su recuperación de sesión. | Tests del api-client |
| B42 | Errores visibles en markup, role=alert, labels y vínculos aria; requisitos incluyen texto de cumplimiento, no solo color. | Tests de componentes, código |
| B43 | Botones principales y enlaces de recuperación usan tokens brand-primary; inputs y controles tienen reemplazo de foco mediante ring/borde. | Código |

Los textos de 429 y 503 son seguros. El 429 no se transforma en el cooldown normal de reenvío de 60 segundos.

## C. Backend real

Servicios levantados temporalmente en las URLs solicitadas:

- Frontend: `http://localhost:3002`, Next dev en puerto 3002.
- Backend: `http://localhost:3000/api/v1`, Nest en watch.
- Backend con NODE_ENV=test para evitar tareas periódicas ajenas; recuperación en su modo disabled por defecto. No se ejecutó ensure-db, migraciones, seeds ni cambios de credenciales.

| Petición | Resultado |
|---|---|
| GET /login en frontend | 200 |
| GET /recuperar-contrasena en frontend | 200 |
| OPTIONS forgot-password desde localhost:3002 | 204; origen y credenciales permitidos |
| POST forgot-password inicial | 200 |
| POST forgot-password de reenvío | 200 |
| POST verify-reset-code | 503 / RESET_NOT_CONFIGURED |
| POST reset-password y reintento | 503 / RESET_NOT_CONFIGURED |

Hubo una tercera solicitud forgot-password 200 para preparar el escenario de error del paso 3. No hubo 404 ni refresh de sesión en estas operaciones.

El paso 3 se preparó mediante la infraestructura contractual existente porque verify real no puede emitir un grant en este ambiente. El POST de reset fue real, con un fixture de formato no válido como autorización real. Solo se comprobó su rechazo 503 y el manejo del frontend. No se fabricó ni utilizó un grant válido, ni se cambió una contraseña.

El JSON no contiene correos de cuentas, OTP, contraseñas, grants ni secretos; registra campos, estados y resultados. Ambos servicios temporales quedaron detenidos.

## D. Tests contractuales

La suite aprobó la verificación satisfactoria, los códigos inválidos/vencidos, respuestas malformadas, rate limiting y errores de todos los pasos; las reglas de contraseña, el reset exitoso, la limpieza de secretos, el modal y la redirección temporal.

Estos resultados no demuestran entrega de correo, OTP válido real, persistencia de un reset real o login posterior. Las cuatro suites dirigidas del backend son pruebas de dominio/criptografía/límites/transporte con sus dobles de prueba; no se presentan como E2E contra Neon.

## E. Pendientes de integración

### Por configuración Backend

1. Envío y recepción real del código en una cuenta de prueba segura.
2. Verificación real de ese código y obtención de un grant real.
3. Reset real exitoso con ese grant.
4. Inicio de sesión real con la nueva contraseña.

Motivo comprobado: no hay OTP_HMAC_SECRET configurado y el modo de correo efectivo es disabled. No se agregaron secretos ni se crearon cuentas. Estado de estos escenarios: **PENDIENTE DE INTEGRACIÓN / CONFIGURACIÓN BACKEND**.

### Por disponibilidad de navegador

La herramienta no encontró aplicaciones/navegadores. El acceso nativo devolvió «native pipe unavailable» y el navegador integrado devolvió «Browser is not available: iab».

El usuario indicó expresamente: «Continuar y registrar revisión visual pendiente». Por ello se difirió esa revisión y no se atribuyó aprobación visual a los tests/HTML.

## F. Responsive

| Tamaño solicitado | Estado | Pendientes |
|---|---|---|
| Móvil 375×812 | PENDIENTE VISUAL | Overflow horizontal, legibilidad de stepper/textos, seis inputs, botones, modal y header/footer. |
| Escritorio 1366×768 o 1440×900 | PENDIENTE VISUAL | Centrado, ancho, alineación, uniformidad de OTP y posición del modal. |

Se revisaron clases responsive y min-w-0/wrap-anywhere. No se midió layout ni se generaron capturas: esa inspección no sustituye la revisión solicitada en navegador.

## G. Accesibilidad

- Aprobado por tests/código: labels, seis casillas identificadas, aria-invalid/aria-describedby, anuncios de error y estado, semántica del modal, loading/disabled y callbacks de foco/Backspace.
- Los controles de correo, OTP, cambiar correo, volver, reenviar, verificar, passwords y actualizar tienen estilos de foco declarados mediante ring/borde; los botones principales usan brand-primary.
- Pendiente en navegador: recorrido físico completo Tab/Shift+Tab, Enter, orden real, foco visible, foco del diálogo y usabilidad con tamaños móvil/escritorio.
- No se declara aprobado el acceso físico por teclado ni se afirma que todos los controles sean accesibles a partir de la inspección estática.

## H. Validaciones técnicas

| Validación | Resultado |
|---|---|
| Pruebas frontend de recuperación | 188 aprobadas, 0 fallidas |
| ESLint de password-recovery y api-client | OK |
| pnpm exec tsc --noEmit | OK |
| pnpm build de frontend | OK |
| Pruebas backend dirigidas | 4 suites, 22 tests aprobados |
| pnpm build de backend | OK |
| git diff --check | OK |
| Archivos Git sin resolver | Ninguno |
| Código frontend/backend respecto de HEAD | Sin modificaciones |

Comandos utilizados:

```text
front-end:
node --test src/features/password-recovery/tests/*.test.mjs src/features/password-recovery/lib/recovery-validation.test.mjs
pnpm exec eslint src/features/password-recovery src/lib/api-client.ts
pnpm exec tsc --noEmit
pnpm build

backend:
pnpm build
pnpm exec jest --runInBand --runTestsByPath src/module/customers/password-reset/customer-password-reset.service.spec.ts src/module/customers/password-reset/password-reset-crypto.service.spec.ts src/module/customers/password-reset/password-reset-limiter.service.spec.ts src/module/customers/password-reset/password-reset-mail.service.spec.ts

raíz:
git diff --check
git diff --name-only --diff-filter=U
git status -sb
```

El total 188 incluye el archivo unitario de lib además de tests/*.test.mjs; omitir ese archivo reduce el total. Las pruebas backend se ejecutaron juntas sobre los mismos cuatro archivos solicitados.

## I. Estado final

**TASK 1338 COMPLETADA como ejecución de validación y registro de entrega dentro del alcance ajustado por el usuario.**

La evidencia técnica/HTTP quedó registrada y no se detectó un bug del flujo que requiriera cambios. La revisión visual fue diferida expresamente por el usuario. Los escenarios enumerados en E, F y G permanecen pendientes y no se consideran aprobados; el E2E con OTP, reset y login reales requiere configuración Backend.

La rama y el commit base permanecen iguales. Solo se añaden los dos documentos de evidencia. Sin commit ni push.

## Comentario breve para Azure

FE-08: validación técnica y registro de entrega completados. Login y recuperación responden 200; solicitud/reenvío reales 200, contador completo 60→0 con un solo timer y reinicio a 60. Verify/reset reales responden 503 RESET_NOT_CONFIGURED sin 404; los errores conservan estado y permiten reintento. Éxito, modal y redirección a /login a los 3000 ms aprobados mediante tests contractuales. Frontend: 188 tests, lint, TypeScript y build OK. Backend: 22 tests y build OK. Pendientes: OTP/reset/login reales por configuración HMAC/correo, y revisión visual móvil/escritorio/teclado diferida por indicación del usuario. FE-08 completada como validación/evidencias, con esos pendientes expresamente registrados. Sin commit ni push.
