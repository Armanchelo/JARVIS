package mx.jarvis.panel;

import java.util.*;

/** Cuándo suena, se repite o se pospone cada aviso. Sin nada de Android, para probarlo en la PC: tests/ReglasTest.java */
final class Reglas {
  static final long MIN = 60_000, POSPONER = 10 * MIN, ATRASO = 30 * MIN, DIA = 1440 * MIN;
  static final int VECES = 3;

  enum Estado { ESPERA, SUENA, PERDIDO, HECHO }

  static final class Aviso {
    String clave, tipo, texto;
    boolean sonido;
    long ms;                          // la hora que puso JARVIS
    long toca, inicio;                // cuándo le toca sonar aquí, y desde cuándo suena
    int vez;
    boolean local;                    // ya sonó o se pospuso aquí: JARVIS ya no lo manda
    Estado estado = Estado.ESPERA;
    long fin() { return inicio + (tipo.equals("alarma") ? 5 : 1) * MIN; }
    /** Sonando, entre una repetición y otra, o perdido: sigue en pantalla hasta que alguien toque. */
    boolean visible() { return estado == Estado.SUENA || estado == Estado.PERDIDO || estado == Estado.ESPERA && vez > 0; }
  }

  /** Junta la copia con lo que mandó JARVIS. Lo que falta ahí se canceló, salvo que ya fuera su hora: JARVIS solo manda lo que viene. */
  static List<Aviso> mezclar(List<Aviso> copia, List<Aviso> nueva, long servidor) {
    Map<String, Aviso> todo = new LinkedHashMap<>();
    for (Aviso a : nueva) todo.put(a.clave, a);
    for (Aviso a : copia) {
      if (a.estado == Estado.HECHO && a.ms < servidor - DIA) continue;
      if (a.local || !todo.containsKey(a.clave) && a.ms <= servidor + 2000) todo.put(a.clave, a);   // 2 s: el encabezado Date puede ir atrás
    }
    return new ArrayList<>(todo.values());
  }

  /** Lleva cada aviso a donde debe estar a esta hora. Sirve igual a tiempo que después de un apagón. */
  static boolean avanzar(List<Aviso> lista, long ahora) {
    boolean cambio = false;
    for (Aviso a : lista) {
      if (a.estado == Estado.SUENA && a.inicio > ahora) { a.inicio = ahora; cambio = true; }        // atrasaron el reloj
      if (a.estado == Estado.SUENA && ahora >= a.fin()) {
        boolean repite = a.tipo.equals("alarma") && a.vez < VECES;
        a.estado = repite ? Estado.ESPERA : Estado.PERDIDO;
        if (repite) a.toca = a.inicio + POSPONER;
        cambio = true;
      }
      if (a.estado == Estado.ESPERA && a.toca <= ahora) {
        a.local = cambio = true;
        if (ahora - a.toca > ATRASO) a.estado = Estado.PERDIDO;
        else { a.estado = Estado.SUENA; a.inicio = ahora; a.vez++; }
      }
    }
    return cambio;
  }

  /** `claves`: lo que estaba en pantalla al tocar, para no apagar algo que empezó en ese instante. */
  static void apagar(List<Aviso> lista, Collection<String> claves) {
    for (Aviso a : lista) if (a.visible() && claves.contains(a.clave)) a.estado = Estado.HECHO;
  }

  static void posponer(List<Aviso> lista, Collection<String> claves, long ahora) {
    for (Aviso a : lista) if (a.visible() && claves.contains(a.clave)) { a.estado = Estado.ESPERA; a.toca = ahora + POSPONER; a.vez = 0; }
  }

  /** Lo que se atendió en otro equipo. Repetir la misma orden no cambia nada; una que llega tarde no se obedece. */
  static void ordenar(List<Aviso> lista, String clave, String orden, long hasta, long ahora) {
    for (Aviso a : lista) {
      if (!a.local || !a.clave.equals(clave) || a.estado == Estado.HECHO) continue;
      if (orden.equals("apagar")) a.estado = Estado.HECHO;
      else if (orden.equals("posponer") && hasta > ahora && (a.estado != Estado.ESPERA || a.toca < hasta)) { a.estado = Estado.ESPERA; a.toca = hasta; a.vez = 0; }
    }
  }

  /** El siguiente momento en que algo empieza o termina de sonar; 0 si no hay. */
  static long proxima(List<Aviso> lista) {
    long p = Long.MAX_VALUE;
    for (Aviso a : lista) if (a.estado == Estado.ESPERA) p = Math.min(p, a.toca); else if (a.estado == Estado.SUENA) p = Math.min(p, a.fin());
    return p == Long.MAX_VALUE ? 0 : p;
  }
}
