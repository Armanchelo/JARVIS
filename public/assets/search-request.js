// ¿El mensaje pide buscar en internet? Solo peticiones directas («busca en internet…»),
// no cualquier mención de buscar. Prueba: node tests/search-request.mjs
const VERBO = '(?:b[uú]sca(?:me|lo|la|los|las|melo|mela)?|investiga(?:me)?|invest[ií]ga(?:lo|la|los|las)|consulta(?:lo|la)?|cons[uú]lta(?:lo|la)|checa(?:lo|la)?|revisa(?:lo|la)?|rev[ií]sa(?:lo|la)'
  + '|(?:puedes|podr[ií]as|quiero|necesito) (?:que )?(?:lo |la )?(?:buscar|busques|investigar|investigues|consultar|consultes)(?:lo|la|me)?)';
const DONDE = '(?:en|por) (?:el |la )?(?:internet|web|red|google|l[ií]nea(?! de))';
const PIDE = new RegExp(`(?<!\\b(?:que|no|se|lo|la) )(?<![\\p{L}\\p{N}])(?:${VERBO}(?![\\p{L}])[^.?!\\n]{0,80}?(?<![\\p{L}])${DONDE}(?![\\p{L}])|googl[eé]a(?:lo|la|me)?(?![\\p{L}]))`, 'iu');

// Respuesta corta a un ofrecimiento de JARVIS: «sí, búscalo», «búscalo por favor».
const ACEPTA = /^\s*(?:s[ií]|ok|va|dale|claro|por favor)?[\s,.]*(?:por favor[\s,]*)?(?:b[uú]sca|invest[ií]ga)(?:lo|la|los|las)(?:[\s,]*por favor)?[\s.!]*$/iu;

export const pideBusqueda = texto => PIDE.test(texto) || ACEPTA.test(texto);
