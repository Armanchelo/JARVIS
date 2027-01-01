package mx.jarvis.panel;

import android.app.Activity;
import android.content.Intent;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import mx.jarvis.panel.Reglas.*;

/** La pantalla de la alarma. No usa la página: sirve aunque JARVIS no conteste. */
public class Suena extends Activity {
  private final Handler reloj = new Handler();
  private final Runnable pinta = this::pinta;
  private final List<String> claves = new ArrayList<>();
  private TextView hora, que;
  private Button posponer, apagar;

  @Override protected void onCreate(Bundle estado) {
    super.onCreate(estado);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
    LinearLayout col = new LinearLayout(this);
    col.setOrientation(LinearLayout.VERTICAL);
    col.setGravity(Gravity.CENTER);
    col.setBackgroundColor(0xFF01040A);
    col.addView(hora = texto(72, 0xFF4DBDFF));
    col.addView(que = texto(28, 0xFFE2F4FF));
    LinearLayout fila = new LinearLayout(this);
    fila.setGravity(Gravity.CENTER);
    fila.addView(posponer = boton("Posponer 10 minutos", 0xFF0E2A3F, 0xFFE2F4FF, () -> Avisos.posponer(this, claves)));
    fila.addView(apagar = boton("Apagar", 0xFF4DBDFF, 0xFF01040A, () -> Avisos.apagar(this, claves)));
    col.addView(fila);
    setContentView(col);
  }

  private TextView texto(int tam, int color) {
    TextView t = new TextView(this);
    t.setTextSize(tam);
    t.setTextColor(color);
    t.setGravity(Gravity.CENTER);
    t.setMaxLines(6);
    t.setPadding(32, 0, 32, 32);
    return t;
  }

  private Button boton(String nombre, int fondo, int color, Runnable accion) {
    Button b = new Button(this);
    b.setText(nombre);
    b.setAllCaps(false);
    b.setTextSize(26);
    b.setTextColor(color);
    b.setBackgroundColor(fondo);
    float dp = getResources().getDisplayMetrics().density;
    LinearLayout.LayoutParams m = new LinearLayout.LayoutParams((int) (320 * dp), (int) (110 * dp));
    m.setMargins(16, 16, 16, 16);
    b.setLayoutParams(m);
    b.setOnClickListener(v -> { accion.run(); startService(new Intent(this, Timbre.class)); pinta(); });   // el servicio calla al momento
    return b;
  }

  private void pinta() {
    reloj.removeCallbacks(pinta);
    List<Aviso> v = Avisos.visibles(this);
    if (v.isEmpty()) { finish(); return; }
    claves.clear();
    StringBuilder s = new StringBuilder();
    boolean perdidos = true;
    for (Aviso a : v) {
      claves.add(a.clave);
      perdidos &= a.estado == Estado.PERDIDO;
      if (s.length() > 0) s.append('\n');
      s.append(a.texto.isEmpty() ? a.tipo.equals("temporizador") ? "Temporizador" : "Alarma" : a.texto).append(" · ")
          .append(a.estado == Estado.PERDIDO ? "nadie la atendió, era a las " + hora(a.ms) : a.estado == Estado.ESPERA ? "vuelve a sonar a las " + hora(a.toca) : hora(a.ms));
    }
    hora.setText(hora(System.currentTimeMillis()));
    que.setText(s);
    posponer.setVisibility(perdidos ? View.GONE : View.VISIBLE);
    apagar.setText(perdidos ? "Quitar" : "Apagar");
    reloj.postDelayed(pinta, 1000);
  }

  private static String hora(long ms) {
    Calendar c = Calendar.getInstance();
    c.setTimeInMillis(ms);
    int h = c.get(Calendar.HOUR);
    return String.format(Locale.US, "%d:%02d %s", h == 0 ? 12 : h, c.get(Calendar.MINUTE), c.get(Calendar.AM_PM) == Calendar.AM ? "a.m." : "p.m.");
  }

  @Override protected void onResume() { super.onResume(); pinta(); }
  @Override protected void onPause() { reloj.removeCallbacks(pinta); super.onPause(); }
  @Override public void onBackPressed() { }   // no se calla por accidente
}
