package mx.jarvis.panel;

import android.app.*;
import android.content.*;
import android.os.PowerManager;
import android.util.Log;
import java.io.*;
import java.net.*;
import java.util.*;
import mx.jarvis.panel.Reglas.*;
import org.json.*;

/** La copia de las alarmas en la tablet: la pide a JARVIS cada minuto, la guarda y la programa en el reloj de Android. */
public class Avisos extends BroadcastReceiver {
  private static final String PIDE = "mx.jarvis.panel.PIDE", TOCA = "mx.jarvis.panel.TOCA";
  private static final Object TURNO = new Object();   // una petición a la vez; no detiene a lo que suena
  private static List<Aviso> lista;                   // solo con el candado de la clase

  @Override public void onReceive(Context c, Intent i) {
    if (PIDE.equals(i.getAction())) { arrancar(c); return; }
    if (!TOCA.equals(i.getAction())) arrancar(c);      // encendió la tablet o se actualizó la app
    Timbre.despierta(c, 30_000);
    c.startService(new Intent(c, Timbre.class));
  }

  /** Pide la lista y deja puesta la siguiente petición. */
  static void arrancar(Context c) {
    ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).setExact(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + Reglas.MIN, aviso(c, PIDE));
    programar(c);
    pedir(c);
  }

  static void pedir(Context contexto) {
    Context c = contexto.getApplicationContext();
    PowerManager.WakeLock despierto = ((PowerManager) c.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "jarvis:pide");
    despierto.acquire(20_000);
    new Thread(() -> {
      synchronized (TURNO) {
        try {
          HttpURLConnection r = mandar(c, "/api/alarmas/tablet", reporte(c));
          if (r.getResponseCode() != 200) throw new IOException("HTTP " + r.getResponseCode());
          JSONObject contesta = new JSONObject(new String(bytes(r), "UTF-8"));
          mezclar(c, leer(contesta.getJSONArray("proximas"), false), contesta.getJSONArray("ordenes"), r.getHeaderFieldDate("Date", System.currentTimeMillis()));
        } catch (IOException | JSONException | RuntimeException e) { Log.w("JARVIS", "Sigue la copia anterior: " + e); }
      }
      if (despierto.isHeld()) despierto.release();
    }).start();
  }

  static HttpURLConnection mandar(Context c, String ruta, JSONObject cuerpo) throws IOException {
    HttpURLConnection r = (HttpURLConnection) new URL(new URL(c.getString(R.string.url)), ruta).openConnection();
    r.setConnectTimeout(5000);
    r.setReadTimeout(5000);
    r.setRequestMethod("POST");
    r.setRequestProperty("Content-Type", "application/json");
    r.setDoOutput(true);
    try (OutputStream s = r.getOutputStream()) { s.write(cuerpo.toString().getBytes("UTF-8")); }
    return r;
  }

  static byte[] bytes(HttpURLConnection r) throws IOException {
    try (InputStream de = r.getInputStream()) {
      ByteArrayOutputStream a = new ByteArrayOutputStream();
      byte[] parte = new byte[8192];
      for (int n; (n = de.read(parte)) > 0; ) a.write(parte, 0, n);
      return a.toByteArray();
    }
  }

  /** Lo que ya sonó aquí y nadie ha atendido, para verlo y apagarlo desde otro equipo. */
  private static synchronized JSONObject reporte(Context c) throws JSONException {
    JSONArray v = new JSONArray();
    for (Aviso a : lista(c)) if (a.local && a.estado != Estado.HECHO)
      v.put(new JSONObject().put("clave", a.clave).put("tipo", a.tipo).put("texto", a.texto).put("estado", a.estado.name()).put("toca", a.toca));
    return new JSONObject().put("avisos", v);
  }

  private static synchronized void mezclar(Context c, List<Aviso> nueva, JSONArray ordenes, long servidor) throws JSONException {
    lista = Reglas.mezclar(lista(c), nueva, servidor);
    for (int i = 0; i < ordenes.length(); i++) {
      JSONObject o = ordenes.getJSONObject(i);
      Reglas.ordenar(lista, o.getString("clave"), o.getString("orden"), o.getLong("hasta"), System.currentTimeMillis());
    }
    guardar(c);
  }

  static synchronized void avanzar(Context c) { if (Reglas.avanzar(lista(c), System.currentTimeMillis())) guardar(c); }
  static synchronized void apagar(Context c, Collection<String> claves) { Reglas.apagar(lista(c), claves); guardar(c); pedir(c); }
  static synchronized void posponer(Context c, Collection<String> claves) { Reglas.posponer(lista(c), claves, System.currentTimeMillis()); guardar(c); pedir(c); }

  static synchronized List<Aviso> visibles(Context c) {
    List<Aviso> v = new ArrayList<>();
    for (Aviso a : lista(c)) if (a.visible()) v.add(a);
    return v;
  }

  private static synchronized void programar(Context c) {
    AlarmManager reloj = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
    long p = Reglas.proxima(lista(c));
    if (p == 0) reloj.cancel(aviso(c, TOCA)); else reloj.setAlarmClock(new AlarmManager.AlarmClockInfo(p, null), aviso(c, TOCA));
  }

  private static PendingIntent aviso(Context c, String accion) {
    return PendingIntent.getBroadcast(c, 0, new Intent(accion, null, c, Avisos.class).addFlags(Intent.FLAG_RECEIVER_FOREGROUND), PendingIntent.FLAG_UPDATE_CURRENT);
  }

  private static SharedPreferences disco(Context c) { return c.getSharedPreferences("avisos", Context.MODE_PRIVATE); }

  private static List<Aviso> lista(Context c) {
    if (lista == null) try { lista = leer(new JSONArray(disco(c).getString("lista", "[]")), true); }
    catch (JSONException | RuntimeException e) { Log.e("JARVIS", "Copia dañada", e); lista = new ArrayList<>(); }
    return lista;
  }

  private static void guardar(Context c) {
    JSONArray todo = new JSONArray();
    try {
      for (Aviso a : lista) todo.put(new JSONObject().put("clave", a.clave).put("tipo", a.tipo).put("texto", a.texto).put("sonido", a.sonido).put("ms", a.ms)
          .put("toca", a.toca).put("inicio", a.inicio).put("vez", a.vez).put("local", a.local).put("estado", a.estado.name()));
    } catch (JSONException e) { throw new IllegalStateException(e); }
    if (!todo.toString().equals(disco(c).getString("lista", ""))) disco(c).edit().putString("lista", todo.toString()).commit();   // commit: la tablet se apaga de golpe
    programar(c);
  }

  private static List<Aviso> leer(JSONArray todo, boolean deDisco) throws JSONException {
    List<Aviso> l = new ArrayList<>();
    for (int i = 0; i < todo.length(); i++) {
      JSONObject o = todo.getJSONObject(i);
      Aviso a = new Aviso();
      a.clave = o.getString("clave"); a.tipo = o.getString("tipo"); a.texto = o.getString("texto");
      a.sonido = o.getBoolean("sonido"); a.ms = a.toca = o.getLong("ms");
      if (deDisco) {
        a.toca = o.getLong("toca"); a.inicio = o.getLong("inicio"); a.vez = o.getInt("vez");
        a.local = o.getBoolean("local"); a.estado = Estado.valueOf(o.getString("estado"));
      }
      l.add(a);
    }
    return l;
  }
}
