# Validación local de PPstreams

## Dos productos distintos

- **Aplicación**: `npm run build` genera `dist/`. Conserva la configuración de Cloudflare, la comprobación de rol y los permisos revocables. Para probarla con el entorno completo hacen falta los enlaces y la configuración de ensayo de [Directos](directos-seguros.md). Nunca utilices una base de producción para las pruebas.
- **Demo de revisión**: `npm run build:preview` genera exclusivamente `dist-preview/`. Sitio estático sin funciones, sin autenticación, sin proveedores y sin contenido de producción. Las fichas y los dibujos son ficticios. El vídeo de Directos se genera en el dispositivo y la simulación de reconexión no realiza llamadas externas. No sirve para medir la fiabilidad de una emisión real.

No mezcles ambas carpetas. Sirve la demo por HTTP en la raíz o en una subcarpeta con barra final, por ejemplo `/PPstreams/`. La demo utiliza recursos relativos y navegación con `#/series` y `#/directos`, sin reescritura ni fallback. En Pages publica el contenido de `dist-preview/`, nunca la raíz del proyecto. El archivo `_headers` es opcional; la página también incluye una política de contenido sin conexiones de red. En el alojamiento de la demo no vincules Functions, D1, secretos, roles ni listas de reproducción.

## Comprobaciones antes de proponer una publicación

1. Node 24, dependencias del archivo de bloqueo. `npm run lint` y `npm test`. La base de las pruebas de sesión es SQLite en memoria.
2. `npm run test:e2e`: recompila la aplicación y prueba el paquete actual con el servidor local de fixtures en el puerto 8788. Cierra otro servidor de pruebas que ya ocupe ese puerto. Se usa Chromium por defecto; si ya está instalado Chrome, establece `PLAYWRIGHT_CHANNEL=chrome` en la sesión.
3. `npm run test:preview`: compila la demo aparte, comprueba los archivos y recorre Inicio, Películas, Series y Directos de prueba en perfiles limpios (390 y 1280 px). Las solicitudes ajenas al servidor local y a rutas de API hacen fallar el control.
4. Si el entorno de ensayo está autorizado, validar por separado Android y Safari de iPhone, con giro permitido y bloqueado. Probar huecos de búfer, retroceso, pausa, salida, cambio de canal, sesión vencida y retirada efectiva del acceso. En una TV comprobar tanto mando como receptor Cast: no son la misma interfaz. No prometer que el sistema operativo acepte el giro.
5. Con contenidos de prueba propios, medir por modo y canal los arranques independientes, el tiempo al primer fotograma, las recuperaciones y los cortes por hora. Cubrir una sesión prolongada con renovación. No registrar cuentas, cookies, URL de vídeo, claves ni parámetros de autorización. No proyectar la tasa de una simulación a toda la plataforma.

## Alcance del catálogo

Series lee los campos descriptivos de la segunda pestaña, agrupa las variantes por título y año y no deduce temporadas, capítulos ni enlaces. Un cambio de esquema debe tratarse como error de origen, no como una biblioteca vacía. Confirmar en el entorno de ensayo que la fuente autorizada conserva el rango y la cabecera esperados. Películas admite únicamente enlaces HTTPS de columnas explícitas. Las nuevas claves no dependen de la posición de las filas; las direcciones antiguas basadas en posición no se reasignan arbitrariamente.
