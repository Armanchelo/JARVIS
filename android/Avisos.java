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
          HttpURLConnection r = abrir(c, "/api/alarmas/proximas");
          if (r.getResponseCode() != 200) throw new IOException("HTTP " + r.getResponseCode());
          List<Aviso> nueva = leer(new String(bytes(r), "UTF-8"), false);
          mezclar(c, nueva, r.getHeaderFieldDate("Date", System.currentTimeMillis()));
        } catch (IOException | JSONException | RuntimeException e) { Log.w("JARVIS", "Sigue la copia anterior: " + e); }
      }
      if (despierto.isHeld()) despierto.release();
    }).start();
  }

  static HttpURLConnection abrir(Context c, String ruta) throws IOException {
    HttpURLConnection r = (HttpURLConnection) new URL(new URL(c.getString(R.string.url)), ruta).openConnection();
    r.setConnectTimeout(5000);
    r.setReadTimeout(5000);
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

  private static synchronized void mezclar(Context c, List<Aviso> nueva, long servidor) {
    lista = Reglas.mezclar(lista(c), nueva, servidor);
    guardar(c);
  }

  static synchronized void avanzar(Context c) { if (Reglas.avanzar(lista(c), System.currentTimeMillis())) guardar(c); }
  static synchronized void apagar(Context c, Collection<String> claves) { Reglas.apagar(lista(c), claves); guardar(c); }
  static synchronized void posponer(Context c, Collection<String> claves) { Reglas.posponer(lista(c), claves, System.currentTimeMillis()); guardar(c); }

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
    if (lista == null) try { lista = leer(disco(c).getString("lista", "[]"), true); }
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

  private static List<Aviso> leer(String json, boolean deDisco) throws JSONException {
    JSONArray todo = new JSONArray(json);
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
