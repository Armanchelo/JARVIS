// =============================================================================
//  ZONAS INTERACTIVAS DEL CUARTO
// =============================================================================
//
//  Cada zona es un área de la foto que brilla al pasar el cursor y lleva a algún
//  lugar al tocarla. Para agregar una, copia un bloque, cambia sus datos y guarda:
//  basta con recargar la página, no hay que reiniciar nada.
//
//  Campos de cada zona:
//
//    id          Nombre corto y único (sin espacios). Ej: 'poster-spiderman'
//
//    nombre      Lo que se lee al pasar el cursor y lo que anuncia un lector de
//                pantalla. Ej: 'Póster: mi colección de cómics'
//
//    destino     A dónde lleva al tocarla:
//                  '#/pizarron', '#/servidor', '#/herramientas', '#/libros', '#/platica'
//                        → abre esa vista con zoom (sin recargar la página)
//                  'luz' → prende/apaga la luz del escritorio
//                  '/shparro/tools/cem-elevation/'   → una página de este servidor
//                  'https://...'         → cualquier otra página
//
//    nuevaPestana  (opcional) true para abrir el destino en otra pestaña.
//
//    horizontal  Límites en la foto horizontal (la de computadora).
//    vertical    Límites en la foto vertical (la del celular).
//                Son puntos "x,y" separados por espacios, en píxeles de la foto
//                original, recorriendo el borde del objeto. Si una zona no tiene
//                límites para una foto, en esa foto no aparece.
//
//  ¿Cómo saco o corrijo los puntos?  Abre la página con  ?medir  al final:
//      https://jarvis.taile903b4.ts.net/cuarto/?medir
//  (desde la laptop es más preciso). Aparece un panel abajo a la izquierda.
//
//    1. En "Zona" elige la zona a corregir (ej. pizarron) y aparecen sus
//       límites como puntos azules. Para una zona nueva deja "Nueva".
//    2. Edita:
//         - Arrastra un punto para moverlo.
//         - Clic en la foto agrega un punto; con 3 o más se inserta en el
//           lado más cercano del contorno (para una zona nueva, haz clic
//           siguiendo el borde del objeto, en orden).
//         - Toca un punto (se pone rosa) y "Borrar punto" o la tecla Supr
//           para quitarlo.
//    3. Zoom: rueda del mouse (hacia el cursor) y arrastra la foto para
//       moverte; en el celular, pellizca. "Quitar zoom" vuelve a la normal.
//    4. "Copiar" copia la línea completa, ej.  horizontal: '1672,857 ...',
//       Pégala aquí en lugar de la línea "horizontal:" (o "vertical:") de esa
//       zona y guarda. Recarga la página (Ctrl+Shift+R) para verla.
//    5. Para la otra foto, gira el celular o haz la ventana angosta/ancha:
//       el panel carga solo los límites de esa foto.
//
//  La línea punteada sobre cada objeto es el contorno que está guardado ahora,
//  para comparar mientras editas. "Salir" vuelve a la página normal.
//
//  El orden de la lista es el orden en que se recorren con la tecla Tab y en
//  que se iluminan al cargar. Si dos zonas se enciman, gana la de más abajo.
// =============================================================================

export const ZONAS = [
  {
    id: 'pizarron',
    nombre: 'Pizarrón: pendientes, notas, recordatorios e información del día',
    destino: '#/pizarron',
    horizontal: '1605,818 2250,880 2285,1440 1975,1452 1965,1760 1710,1770',
    vertical: '40,2118 915,2222 965,2985 548,2995 545,3330 245,3365',
  },
  {
    id: 'laptop',
    nombre: 'Laptop: estado del servidor',
    destino: '#/servidor',
    horizontal: '1975,1468 2300,1430 2318,1610 2465,1762 2120,1850 2000,1700',
    vertical: '540,2995 985,2962 1000,3195 1180,3410 700,3530 580,3290',
  },
  {
    id: 'monitores',
    nombre: 'Monitores: abrir SHParro',
    destino: '/shparro/',
    horizontal: '2688,1328 3152,1372 3700,1472 3685,1945 3140,1745 2690,1655',
    vertical: '1480,2835 2075,2915 2775,3075 2740,3690 2050,3360 1482,3235',
  },
  {
    id: 'libros',
    nombre: 'Librero: mis libros',
    destino: '#/libros',
    horizontal: '2395,993 2752,998 2754,1234 2400,1242',
    vertical: '1128,2368 1568,2378 1570,2702 1135,2710',
  },
  {
    id: 'apagador',
    nombre: 'Apagador de la luz del escritorio',
    destino: 'luz',
    horizontal: '3605,1272 3702,1272 3705,1440 3608,1440',
    vertical: '2655,2800 2795,2800 2800,3020 2660,3020',
  },

  // Ejemplo de una zona que lleva a otra página (quita las // para activarla
  // y pon los límites reales con ?medir):
  // {
  //   id: 'poster',
  //   nombre: 'Póster: abrir SHParro',
  //   destino: '/shparro/',
  //   horizontal: '0,0 100,0 100,100 0,100',
  //   vertical: '0,0 100,0 100,100 0,100',
  // },
];
