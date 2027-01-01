// Órdenes que la página cumple sola, sin preguntarle al modelo. Solo si son todo el mensaje. Prueba: node tests/commands.mjs
const ORDENES = Object.entries({
  deshacer: 'deshaz(?:lo| eso| lo ultimo| el ultimo cambio| ese cambio)?|deshacer',
  seguir: '(?:sigue|continua)(?: leyendo)?|lee (?:el resto|lo que falta|lo demas)',
  callar: 'callate|silencio|guarda silencio|deja de (?:hablar|leer)',
  apagar: '(?:apaga|quita|desactiva) la voz|ya no (?:hables|leas)(?: en voz alta)?',
  encender: '(?:enciende|prende|activa|pon) la voz|(?:habla|lee|contesta)(?:me)? en voz alta',
  lento: '(?:(?:habla|lee)(?:me)? )?(?:mas (?:despacio|lento)|menos rapido)',
  rapido: '(?:(?:habla|lee)(?:me)? )?(?:mas (?:rapido|aprisa)|menos lento)',
  fuerte: '(?:(?:habla|lee)(?:me)? )?mas (?:fuerte|alto)|sube(?:le)? (?:el volumen|a la voz|la voz)',
  quedo: '(?:(?:habla|lee)(?:me)? )?mas (?:quedo|bajo|bajito)|baja(?:le)? (?:el volumen|a la voz|la voz)',
  nueva: '(?:abre |empieza |inicia )?(?:una )?nueva platica|(?:empieza|inicia) otra platica',
  cerrar: '(?:cierra|termina) la platica',
}).map(([id, frase]) => [id, new RegExp(`^(?:${frase})$`)]);

/** La orden que es el mensaje, o undefined. No importan acentos, mayúsculas, «Jarvis» ni «por favor». */
export function orden(texto) {
  const t = texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^(?:(?:oye|ok|jarvis|por favor) )+/, '').replace(/(?: (?:jarvis|por favor))+$/, '');
  return ORDENES.find(([, frase]) => frase.test(t))?.[0];
}
