package mx.jarvis.panel;

import java.util.*;
import mx.jarvis.panel.Reglas.*;

/** javac -d CARPETA android/Reglas.java tests/ReglasTest.java && java -cp CARPETA mx.jarvis.panel.ReglasTest */
public class ReglasTest {
  static final long T = 1_800_000_000_000L, MIN = Reglas.MIN;

  static Aviso a(String clave, String tipo, long ms) {
    Aviso a = new Aviso();
    a.clave = clave; a.tipo = tipo; a.texto = ""; a.sonido = true; a.ms = a.toca = ms;
    return a;
  }
  static List<Aviso> l(Aviso... a) { return new ArrayList<>(Arrays.asList(a)); }
  static void es(Object hay, Object debe) { if (!hay.equals(debe)) throw new AssertionError("hay " + hay + ", debe " + debe); }
  static String claves(List<Aviso> l) { StringBuilder s = new StringBuilder(); for (Aviso x : l) s.append(x.clave); return s.toString(); }

  public static void main(String[] x) {
    // Una alarma sin atender: suena 5 min, vuelve a los 10, tres veces, y queda perdida.
    Aviso a = a("a", "alarma", T);
    List<Aviso> l = l(a);
    es(Reglas.avanzar(l, T - 1), false);
    es(Reglas.proxima(l), T);
    for (int vez = 0; vez < 3; vez++) {
      long en = T + vez * 10 * MIN;
      Reglas.avanzar(l, en); es(a.estado, Estado.SUENA); es(Reglas.proxima(l), en + 5 * MIN);
      es(Reglas.avanzar(l, en + 5 * MIN - 1), false);
      Reglas.avanzar(l, en + 5 * MIN); es(a.estado, vez < 2 ? Estado.ESPERA : Estado.PERDIDO); es(a.visible(), true);
    }
    es(Reglas.proxima(l), 0L);
    Reglas.apagar(l, Arrays.asList("a")); es(a.visible(), false);

    // Posponer: 10 min desde el toque, sin pantalla mientras, y con sus tres veces otra vez.
    a = a("a", "alarma", T); l = l(a);
    Reglas.avanzar(l, T); Reglas.posponer(l, Arrays.asList("a"), T + MIN);
    es(a.visible(), false); es(Reglas.proxima(l), T + 11 * MIN);
    Reglas.avanzar(l, T + 11 * MIN); es(a.estado, Estado.SUENA); es(a.vez, 1);

    // Temporizador: 1 min y perdido. Solo se apaga lo que estaba en pantalla.
    Aviso t = a("t", "temporizador", T), u = a("u", "temporizador", T); l = l(t, u);
    Reglas.avanzar(l, T); Reglas.apagar(l, Arrays.asList("t")); es(t.estado, Estado.HECHO); es(u.estado, Estado.SUENA);
    Reglas.avanzar(l, T + MIN); es(u.estado, Estado.PERDIDO);

    // Apagón: hasta 30 min tarde suena; después, perdida. También si se fue la luz mientras sonaba.
    a = a("a", "alarma", T); Reglas.avanzar(l(a), T + 30 * MIN); es(a.estado, Estado.SUENA);
    a = a("a", "alarma", T); Reglas.avanzar(l(a), T + 31 * MIN); es(a.estado, Estado.PERDIDO);
    a = a("a", "alarma", T); l = l(a); Reglas.avanzar(l, T); Reglas.avanzar(l, T + 12 * MIN); es(a.estado, Estado.SUENA); es(a.vez, 2);
    a = a("a", "alarma", T); l = l(a); Reglas.avanzar(l, T); Reglas.avanzar(l, T + 300 * MIN); es(a.estado, Estado.PERDIDO);
    a = a("a", "alarma", T); l = l(a); Reglas.avanzar(l, T); Reglas.avanzar(l, T - 60 * MIN); es(Reglas.proxima(l), T - 55 * MIN);   // atrasaron el reloj

    // Lo que JARVIS ya no manda: cancelado si es futuro; si ya era su hora, se queda.
    es(claves(Reglas.mezclar(l(a("a", "alarma", T)), l(), T - MIN)), "");
    es(claves(Reglas.mezclar(l(a("a", "alarma", T)), l(), T)), "a");
    es(claves(Reglas.mezclar(l(a("a", "alarma", T)), l(), T - 1000)), "a");
    // Un cambio de texto entra; una pospuesta no se pierde; una apagada no revive aunque el reloj de JARVIS vaya atrás.
    Aviso n = a("a", "alarma", T); n.texto = "nuevo";
    es(Reglas.mezclar(l(a("a", "alarma", T)), l(n), T - MIN).get(0).texto, "nuevo");
    a = a("a", "alarma", T); l = l(a); Reglas.avanzar(l, T); Reglas.posponer(l, Arrays.asList("a"), T);
    es(claves(Reglas.mezclar(l, l(), T + MIN)), "a");
    Reglas.avanzar(l, T + 10 * MIN); Reglas.apagar(l, Arrays.asList("a"));
    l = Reglas.mezclar(l, l(a("a", "alarma", T)), T - MIN); es(l.size(), 1); es(l.get(0).estado, Estado.HECHO);
    es(claves(Reglas.mezclar(l, l(), T + 2 * Reglas.DIA)), "");

    // Órdenes de otro equipo: apagar, también lo pospuesto; posponer una sola vez; nada a lo que no ha sonado.
    a = a("a", "alarma", T); l = l(a);
    Reglas.ordenar(l, "a", "apagar", 0, T - MIN); es(a.estado, Estado.ESPERA);
    Reglas.avanzar(l, T);
    for (int k = 0; k < 2; k++) { Reglas.ordenar(l, "a", "posponer", T + 10 * MIN, T + k); es(a.toca, T + 10 * MIN); es(a.visible(), false); }
    Reglas.avanzar(l, T + 10 * MIN); Reglas.ordenar(l, "a", "posponer", T + 10 * MIN, T + 10 * MIN); es(a.estado, Estado.SUENA);   // llegó tarde
    Reglas.posponer(l, Arrays.asList("a"), T + 11 * MIN); Reglas.ordenar(l, "a", "apagar", 0, T + 12 * MIN); es(a.estado, Estado.HECHO);
    System.out.println("ok");
  }
}
