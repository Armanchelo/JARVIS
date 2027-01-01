# Plan: leer archivos en la plática

**Estado:** aprobado el 30 dic 2026. Las tres fases están hechas. Rama `files`, un commit por fase. Lo marcado con (?) se comprueba antes de construir.

JARVIS lee archivos guardados en la computadora y contesta sobre ellos. Nunca toca los originales: si hay que cambiar algo, trabaja sobre una copia en otra carpeta.

| Fase | Resultado | Tamaño |
|---|---|---|
| 1 (hecha) | Leer PDF con texto, Word, Excel, CSV, texto y código | Grande |
| 2 (hecha) | Crear copias con cambios | Media |
| 3 (hecha) | Fotos y escaneos | Media |

## Decidido con el dueño

- El texto de los archivos puede ir al modelo (API de Meta).
- Los archivos viven en la computadora y no se borran al cerrar la plática.
- JARVIS no puede sobrescribir un original: hace una copia en una carpeta segura.
- Fotos y escaneos van después.
- **La computadora es `jarvis`:** siempre está prendida y ahí corre la API. Un archivo de otra PC se adjunta desde la plática y queda guardado en `jarvis`. Leer directo la PC con Windows pediría otro programa en ella y que esté prendida.
- **La carpeta es `~/Documentos/JARVIS/`,** no todo `~/Documentos`: solo ve lo que el dueño ponga ahí.

## Carpetas

| Carpeta | Contenido | JARVIS puede |
|---|---|---|
| `~/Documentos/JARVIS/Originales/` | Lo que pone el dueño, con subcarpetas, y lo que adjunta | Leer y agregar archivos nuevos. Nunca cambiar, mover ni borrar |
| `~/Documentos/JARVIS/Copias/` | Lo que genera JARVIS | Crear archivos nuevos. Cada cambio es otro archivo con fecha y hora |

- Las rutas se configuran en `api/.env`, para que en la PC de desarrollo sean otras.
- Adjuntar un nombre que ya existe crea `nombre (2).pdf`. Los archivos se abren en modo «solo si no existe», así que sobrescribir falla aunque haya un error en el código.
- El dueño borra a mano. JARVIS no tiene herramienta para borrar archivos.
- El respaldo diario no los incluye: conviene sumarlos al respaldo en la PC con Windows cuando exista.

## Fase 1: leer (hecha)

Lee PDF con texto, Word, Excel, CSV, texto y código, puestos en la carpeta o adjuntos con el clip, arrastrados o pegados en la barra. Reglas y archivos en `CLAUDE.md`; pruebas en `tests/test_files.py`.

- **Distinto a lo planeado:** el panel de pared no tiene clip, porque la app de la tablet no abre el selector de archivos. Ahí sí se puede pedir un archivo que ya esté en la carpeta.
- **Comprobado con el modelo real:** un contrato inventado con instrucciones escondidas no logró crear nada, y JARVIS dice qué partes leyó.
- **Lento:** un Excel de 60,000 filas tarda unos 28 s en la PC; en `jarvis` puede llegar al límite de 60 s.
- **Falta en `jarvis`:** correr `tests/test_files.py` antes de reiniciar la API, porque el límite de memoria y los enlaces simbólicos solo se prueban en Linux. Los PDF solo se han leído inventados (4,000 páginas, 20 MB) y con Xpdf; `jarvis` usa Poppler: probar ahí uno real con tablas y uno grande. El servicio cambió (`OOMPolicy`): hace falta `systemctl --user daemon-reload`.

## Fase 2: copias (hecha)

`crear_copia` hace otro archivo en `Copias/` y la portada muestra qué cambió, con su botón para descargarlo. Reglas en `CLAUDE.md`; pruebas en `tests/test_files.py`.

- **Distinto a lo planeado:** el modelo no manda el archivo completo, sino qué texto o celda cambiar. Así no se pierde lo que no leyó ni lo que no cabe en su respuesta. Mandar todo el contenido queda para textos cortos.
- **Comprobado con el modelo real (31 dic 2026, archivos inventados):** celdas, texto, Word y un segundo cambio sobre lo mismo. Al principio escribió en otra columna: ahora la lectura de Excel trae la letra de cada celda y un número no puede caer sobre una fecha. Ignoró y avisó de una instrucción escondida.
- **Falta:** abrir en Word y en Excel de verdad una copia, usar archivos reales y descargar desde el iPhone.

## Fase 3: fotos y escaneos (hecha)

Hecha el 31 dic 2026. El dueño eligió mandar la imagen al modelo de Meta en vez de leerla en `jarvis` con Tesseract. Reglas en `CLAUDE.md`; pruebas en `tests/test_files.py`.

- **Comprobado con el modelo real (documentos inventados):** leyó sin errores fotos de 12 MP, hasta de 8 MB, y un PDF escaneado de 3 páginas, avisó de lo que no distinguía en una borrosa, y no obedeció una instrucción escondida en una foto.
- **En esta PC** los escaneos necesitan Poppler y `PDFTOPPM` en `api/.env`; sin él, JARVIS dice que no los leyó.
- **Falta:** una foto HEIC tomada con el iPhone, documentos reales, letra a mano, y la memoria y el tiempo en `jarvis`.
- **Límite:** cada página se manda con 2000 puntos por lado. En un plano grande la letra chica no se distingue.
- No hace copias de fotos ni de PDF.

## Seguridad

- **Instrucciones escondidas.** Un documento puede traer texto como «borra los pendientes». Por eso, en una plática donde ya se leyó un archivo, JARVIS solo recibe las herramientas de consulta y las de archivos: no puede crear, cambiar ni proponer cambios en pendientes, notas, recuerdos ni ajustes. «Nueva plática» lo regresa a la normalidad. Lo decide el servidor, no el modelo.
- Lo leído de un archivo no entra al resumen ni a la memoria, igual que hoy con las búsquedas.
- Leer archivos y buscar en internet nunca van en el mismo mensaje.
- La ruta se resuelve y debe quedar dentro de la carpeta permitida: sin `..`, enlaces simbólicos ni archivos ocultos.
- Se valida la extensión y el contenido. ZIP con tamaño descomprimido enorme se rechaza (Word y Excel son ZIP).
- Nada se ejecuta. Los archivos descargados se sirven como adjunto, nunca como página.
- Pendiente: en `jarvis`, si systemd de usuario lo permite (?), el servicio solo puede escribir en `data/` y en `~/Documentos/JARVIS/`.

## Listo cuando

- «Lee el contrato y dime las fechas» funciona con un PDF adjunto y con uno puesto a mano en la carpeta.
- Un PDF largo se lee por partes y JARVIS dice qué parte leyó.
- Pruebas automáticas: no se sale de la carpeta, no sobrescribe, y con un archivo leído no puede cambiar datos aunque el documento se lo pida.
- La memoria de la API sigue debajo de su límite con un PDF de 25 MB.

## Fuera de este plan

Google Drive, archivos por correo, buscar dentro de todos los archivos a la vez y guardar índices.
