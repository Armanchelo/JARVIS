package mx.jarvis.panel;

import android.app.*;
import android.content.*;
import android.media.*;
import android.os.*;
import android.util.Log;
import java.io.*;
import java.net.HttpURLConnection;
import mx.jarvis.panel.Reglas.*;
import org.json.JSONObject;

/** Hace sonar lo que toca. Es un servicio para que siga sonando aunque otra app tape la pantalla de la alarma. */
public class Timbre extends Service {
  private static PowerManager.WakeLock luz;
  private final Handler reloj = new Handler();
  private final Runnable tic = this::tic;
  private AudioTrack tono;
  private MediaPlayer voz;
  private volatile File dicho;      // lo que JARVIS grabó para esta vez, cuando llegue
  private volatile long ronda;      // inicio de lo último que empezó a sonar

  /** Enciende la pantalla y la deja así ese tiempo. */
  @SuppressWarnings("deprecation")
  static void despierta(Context c, long ms) {
    if (luz == null) {
      luz = ((PowerManager) c.getApplicationContext().getSystemService(POWER_SERVICE)).newWakeLock(
          PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "jarvis:timbre");
      luz.setReferenceCounted(false);
    }
    luz.acquire(ms);
  }

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public int onStartCommand(Intent i, int banderas, int id) {
    startForeground(1, new Notification.Builder(this).setSmallIcon(R.drawable.icon).setContentTitle("Alarma de JARVIS")
        .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, Suena.class), 0)).build());
    reloj.removeCallbacks(tic);
    tic();
    if (!Avisos.visibles(this).isEmpty()) startActivity(new Intent(this, Suena.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    return START_STICKY;
  }

  private void tic() {
    Avisos.avanzar(this);
    boolean activo = false;
    Aviso ultimo = null;
    for (Aviso a : Avisos.visibles(this)) if (a.estado == Estado.SUENA) {
      activo = true;
      if (a.sonido && (ultimo == null || a.inicio > ultimo.inicio)) ultimo = a;
    }
    if (!activo) { stopSelf(); return; }
    despierta(this, 5000);
    reloj.postDelayed(tic, 1000);
    try { if (ultimo == null) callar(); else sonar(ultimo); }
    catch (RuntimeException e) { Log.e("JARVIS", "No se pudo sonar", e); }   // la pantalla sigue, y se intenta otra vez en un segundo
  }

  private void sonar(Aviso a) {
    if (ronda != a.inicio) { callar(); ronda = a.inicio; pedirVoz(a, a.inicio); }
    if (tono == null) {
      AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
      int minimo = (audio.getStreamMaxVolume(AudioManager.STREAM_ALARM) + 2) / 3;
      try { if (audio.getStreamVolume(AudioManager.STREAM_ALARM) < minimo) audio.setStreamVolume(AudioManager.STREAM_ALARM, minimo, 0); }
      catch (SecurityException e) { Log.w("JARVIS", "No molestar está activado: " + e); }
      audio.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
      tono = crearTono();
      tono.play();
    }
    long seg = (System.currentTimeMillis() - a.inicio) / 1000;
    if (dicho != null && seg >= 10) {
      File f = dicho;
      dicho = null;
      voz = new MediaPlayer();
      try {
        voz.setAudioAttributes(ALARMA);
        voz.setDataSource(f.getPath());
        voz.prepare();
        voz.start();
      } catch (IOException | IllegalStateException e) { Log.w("JARVIS", "Sin voz: " + e); }
    }
    boolean habla = voz != null && voz.isPlaying();
    tono.setVolume(habla ? .05f : Math.min(1, .2f + .8f * seg / 30));   // el tono nunca se detiene: si la voz falla, la alarma sigue
  }

  private static final AudioAttributes ALARMA = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();

  /** Dos notas y una pausa, 2 segundos que se repiten. */
  private static AudioTrack crearTono() {
    int hz = 22050;
    short[] onda = new short[2 * hz];
    for (int nota = 0; nota < 4; nota++) {
      double f = nota % 2 == 0 ? 880 : 1174.7;
      int desde = (int) (nota * .25 * hz), largo = (int) (.22 * hz);
      for (int k = 0; k < largo; k++) {
        double orilla = Math.min(1, Math.min(k, largo - k) / (.01 * hz)), t = 2 * Math.PI * f * k / hz;   // sin orilla truena
        onda[desde + k] = (short) (24000 * orilla * (.75 * Math.sin(t) + .25 * Math.sin(2 * t)));
      }
    }
    AudioTrack t = new AudioTrack(ALARMA, new AudioFormat.Builder().setSampleRate(hz).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build(), 2 * onda.length, AudioTrack.MODE_STATIC, AudioManager.AUDIO_SESSION_ID_GENERATE);
    t.write(onda, 0, onda.length);
    t.setLoopPoints(0, onda.length, -1);
    return t;
  }

  private void pedirVoz(Aviso a, long de) {
    String que = a.texto.length() > 200 ? a.texto.substring(0, 200) : a.texto;
    String frase = a.tipo.equals("recordatorio") ? "Recordatorio: " + que
        : a.tipo.equals("temporizador") ? "Terminó el temporizador" + (que.isEmpty() ? "." : ": " + que) : que.isEmpty() ? "Es la hora de su alarma." : que;
    new Thread(() -> {
      try {
        HttpURLConnection r = Avisos.abrir(this, "/api/hablar");
        r.setReadTimeout(30_000);
        r.setRequestMethod("POST");
        r.setRequestProperty("Content-Type", "application/json");
        r.setDoOutput(true);
        try (OutputStream s = r.getOutputStream()) { s.write(new JSONObject().put("texto", frase).put("probar", true).toString().getBytes("UTF-8")); }   // probar: las horas de silencio no aplican
        if (r.getResponseCode() != 200) return;
        File f = new File(getCacheDir(), "voz.wav");
        try (FileOutputStream s = new FileOutputStream(f)) { s.write(Avisos.bytes(r)); }
        if (ronda == de) dicho = f;
      } catch (Exception e) { Log.w("JARVIS", "Sin voz: " + e); }
    }).start();
  }

  private void callar() {
    ronda = 0;
    dicho = null;
    if (tono != null) { tono.release(); tono = null; ((AudioManager) getSystemService(AUDIO_SERVICE)).abandonAudioFocus(null); }
    if (voz != null) { voz.release(); voz = null; }
  }

  @Override public void onDestroy() {
    reloj.removeCallbacks(tic);
    callar();
    super.onDestroy();
  }
}
