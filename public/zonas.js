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
//                  '#/pizarron', '#/servidor', '#/herramientas', '#/libros'
//                        → abre esa vista con zoom (sin recargar la página)
//                  'luz' → prende/apaga la luz del escritorio
//                  '/shparro/Web/CEM/'   → una página de este servidor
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
//  ¿Cómo saco los puntos?  Abre la página con  ?medir  al final, por ejemplo:
//      https://jarvis.taile903b4.ts.net/?medir
//  Haz clic alrededor del objeto (en orden, siguiendo su borde) y copia el
//  resultado con el botón "Copiar". Gira el celular o cambia el tamaño de la
//  ventana para medir en la otra foto.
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
    nombre: 'Monitores: mis herramientas',
    destino: '#/herramientas',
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
