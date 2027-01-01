// Un solo cuadro para agregar, cambiar y borrar cualquier cosa de la portada.
import { h } from '../assets/common.js';

/**
 * campos: [{ id, nombre, tipo: 'text' | 'largo' | 'datetime-local' | 'date' | 'time' | 'number' | 'dias' | { valor: 'Texto' }, max, requerido, ejemplo, mas }]. `mas`: otros atributos del campo.
 * guardar(valores) y borrar() devuelven una promesa; si falla, el cuadro sigue abierto con lo escrito. Sin guardar, solo se lee.
 */
const LETRAS = { L: 'lunes', M: 'martes', X: 'miércoles', J: 'jueves', V: 'viernes', S: 'sábado', D: 'domingo' };
/** Siete botones; su valor son los días marcados, 1 lunes a 7 domingo: '12345'. */
function elegirDias(name) {
  const botones = Object.entries(LETRAS).map(([letra, dia]) => h('button', { type: 'button', role: 'checkbox', 'aria-checked': 'false', 'aria-label': dia, onclick(e) { const b = e.currentTarget; b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true')); } }, letra));
  const caja = Object.assign(h('div', { class: 'dias', role: 'group', 'aria-label': 'Días en que se repite' }, botones), { name });
  return Object.defineProperty(caja, 'value', {
    get: () => botones.map((b, i) => b.getAttribute('aria-checked') === 'true' ? i + 1 : '').join(''),
    set(v) { botones.forEach((b, i) => b.setAttribute('aria-checked', String(v.includes(i + 1)))); } });
}

export function editar({ titulo, campos, valores = {}, guardar, borrar, alBorrar }) {
  const regresa = document.activeElement, falla = h('p', { class: 'falla', role: 'alert' });
  const entradas = campos.map(c => {
    const comun = { name: c.id, required: !!c.requerido, ...(c.max && { maxLength: c.max }), ...(c.ejemplo && { placeholder: c.ejemplo }), ...(!guardar && { readOnly: true }), ...c.mas };
    const e = c.tipo === 'largo' ? h('textarea', { ...comun, rows: c.renglones ?? 4 })
      : c.tipo === 'dias' ? elegirDias(c.id)
      : typeof c.tipo === 'object' ? h('select', comun, Object.entries(c.tipo).map(([k, v]) => new Option(v, k)))
        : h('input', { ...comun, type: c.tipo ?? 'text', autocomplete: 'off' });
    e.value = valores[c.id] ?? (typeof c.tipo === 'object' ? Object.keys(c.tipo)[0] : '');
    return e;
  });
  const lee = () => Object.fromEntries(entradas.map(e => [e.name, e.value.trim()])), antes = JSON.stringify(lee());
  let seguro = false, avisado = false;
  async function hacer(accion, mensaje) {
    falla.textContent = ''; botones.forEach(b => { b.disabled = true; });
    try { await accion(); cuadro.close(); } catch (e) { falla.textContent = `${mensaje} ${e instanceof TypeError ? 'No hay conexión con JARVIS.' : e.message}`; }
    botones.forEach(b => { b.disabled = false; });
  }
  const botones = [
    borrar && h('button', { type: 'button', class: 'quitar', onclick(e) {
      if (seguro) return hacer(borrar, 'No se pudo borrar.');
      seguro = true; e.currentTarget.textContent = 'Sí, borrar'; falla.textContent = alBorrar ?? 'Se borra para siempre.';
    } }, 'Borrar'),
    h('button', { type: 'button', class: 'cancelar', onclick: () => cuadro.close() }, guardar ? 'Cancelar' : 'Cerrar'),
    guardar && h('button', { class: 'guardar' }, 'Guardar')].filter(Boolean);
  const cuadro = h('dialog', { class: 'cuadro', 'aria-label': titulo }, h('form', { noValidate: true, onsubmit(e) {
    e.preventDefault(); if (!guardar) return;
    const falta = entradas.find(x => x.required && !x.value.trim());
    if (falta) { falla.textContent = `Falta: ${campos[entradas.indexOf(falta)].nombre.toLowerCase()}.`; falta.focus(); return; }
    hacer(() => guardar(lee()), 'No se pudo guardar.');
  } }, h('h2', {}, titulo), campos.map((c, i) => h(c.tipo === 'dias' ? 'div' : 'label', { class: 'campo' }, h('span', {}, c.nombre), entradas[i])), falla, h('div', { class: 'botones' }, botones)));
  cuadro.addEventListener('cancel', e => { if (!avisado && JSON.stringify(lee()) !== antes) { e.preventDefault(); avisado = true; falla.textContent = 'Hay cambios sin guardar. Oprima Esc otra vez para descartarlos.'; } });
  cuadro.addEventListener('close', () => { cuadro.replaceWith(); if (regresa?.isConnected) regresa.focus(); });
  document.body.append(cuadro); cuadro.showModal(); entradas[0].focus();
}
