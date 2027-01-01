package mx.jarvis.panel;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Handler;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.*;

/** Pantalla de inicio de la tablet: el panel de JARVIS y, si no carga o se pulsa Atrás, un menú que no depende de la red. */
public class Panel extends Activity {
  private static final int REINTENTO = 15000;
  private final Handler reloj = new Handler();
  private final Runnable cargar = this::cargar, tarda = () -> falla("JARVIS no contesta.");
  private Uri inicio;
  private WebView web;
  private View menu;
  private TextView titulo, detalle;
  private PermissionRequest pideMicro;   // espera a que el dueño conteste a Android
  private boolean fallo, cargando;   // onPageFinished también llega tras un error, o si el panel se recarga solo

  @Override protected void onCreate(Bundle estado) {
    super.onCreate(estado);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
    inicio = Uri.parse(getString(R.string.url));
    FrameLayout raiz = new FrameLayout(this);
    raiz.setBackgroundColor(0xFF01040A);
    menu = crearMenu();
    raiz.addView(menu);
    setContentView(raiz);
    crearWeb();
    cargar();
    Avisos.arrancar(this);
  }

  private void crearWeb() {
    web = new WebView(this);
    web.setBackgroundColor(0xFF01040A);
    web.setVisibility(View.INVISIBLE);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setUseWideViewPort(true);
    s.setTextZoom(100);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    web.addJavascriptInterface(new Object() {   // solo nombres fijos: la página no puede pedir otra cosa
      @JavascriptInterface public void abrir(String cual) { runOnUiThread(() -> Panel.this.abrir(cual)); }
      @JavascriptInterface public void sincronizar() { Avisos.pedir(Panel.this); }   // cambió una alarma: sin esperar al minuto
    }, "tablet");
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !esJarvis(r.getUrl()); }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
        if (r.isForMainFrame()) falla(e.getDescription().toString());
      }
      @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
        if (r.isForMainFrame()) falla("El servidor contestó " + e.getStatusCode());
      }
      @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) {
        h.cancel();
        falla("Certificado no válido. Revise la fecha y la hora de la tablet.");
      }
      @Override public void onPageFinished(WebView v, String url) {
        if (!cargando) return;
        cargando = false;
        reloj.removeCallbacks(tarda);
        verPanel();
      }
    });
    web.setWebChromeClient(new WebChromeClient() {   // el micrófono, y solo para la página de JARVIS
      @Override public void onPermissionRequest(PermissionRequest r) {
        if (!esJarvis(r.getOrigin()) || r.getResources().length != 1 || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r.getResources()[0])) { r.deny(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { r.grant(r.getResources()); return; }
        if (pideMicro != null) pideMicro.deny();
        pideMicro = r;
        requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, 1);
      }
      @Override public void onPermissionRequestCanceled(PermissionRequest r) { if (r == pideMicro) pideMicro = null; }
    });
    ((FrameLayout) menu.getParent()).addView(web, 0);
  }

  @Override public void onRequestPermissionsResult(int codigo, String[] permisos, int[] dados) {
    if (pideMicro == null) return;
    if (dados.length > 0 && dados[0] == PackageManager.PERMISSION_GRANTED) pideMicro.grant(pideMicro.getResources()); else pideMicro.deny();
    pideMicro = null;
  }

  private boolean esJarvis(Uri u) {
    return inicio.getScheme().equals(u.getScheme()) && inicio.getEncodedAuthority().equals(u.getEncodedAuthority());
  }

  private void cargar() {
    fallo = false;
    cargando = true;
    reloj.removeCallbacksAndMessages(null);
    reloj.postDelayed(tarda, 2 * REINTENTO);
    web.loadUrl(inicio.toString());
  }

  private void falla(String motivo) {
    fallo = true;
    cargando = false;
    web.stopLoading();
    sendBroadcast(new Intent("com.tailscale.ipn.CONNECT_VPN").setClassName("com.tailscale.ipn", "com.tailscale.ipn.IPNReceiver"));   // al reiniciar la tablet, Tailscale queda apagado
    verMenu("Sin conexión con JARVIS", motivo + "\nReintento cada " + REINTENTO / 1000 + " segundos.");
    reloj.removeCallbacksAndMessages(null);
    reloj.postDelayed(cargar, REINTENTO);
  }

  private void verPanel() { web.setVisibility(View.VISIBLE); menu.setVisibility(View.GONE); }

  private void verMenu(String t, String d) {
    titulo.setText(t);
    detalle.setText(d);
    menu.setVisibility(View.VISIBLE);
    web.setVisibility(View.INVISIBLE);
  }

  private View crearMenu() {
    LinearLayout col = new LinearLayout(this);
    col.setOrientation(LinearLayout.VERTICAL);
    col.setGravity(Gravity.CENTER);
    titulo = texto(30, 0xFFE2F4FF);
    detalle = texto(18, 0xFF82B4D2);
    titulo.setText("JARVIS");
    detalle.setText("Conectando…");
    col.addView(titulo);
    col.addView(detalle);
    LinearLayout fila = new LinearLayout(this);
    fila.setGravity(Gravity.CENTER);
    fila.addView(boton("Panel", this::cargar));
    fila.addView(boton("Ajustes", () -> abrir("ajustes")));
    fila.addView(boton("Wi-Fi", () -> abrir("wifi")));
    fila.addView(boton("Tailscale", () -> abrir("tailscale")));
    fila.addView(boton("Navegador", () -> abrir("navegador")));
    fila.addView(boton("Otras apps", () -> abrir("otras")));
    col.addView(fila);
    return col;
  }

  private TextView texto(int tam, int color) {
    TextView t = new TextView(this);
    t.setTextSize(tam);
    t.setTextColor(color);
    t.setGravity(Gravity.CENTER);
    t.setPadding(24, 0, 24, 24);
    return t;
  }

  private Button boton(String nombre, Runnable accion) {
    Button b = new Button(this);
    b.setText(nombre);
    b.setAllCaps(false);
    b.setTextSize(18);
    b.setMinHeight(96);
    b.setOnClickListener(v -> accion.run());
    return b;
  }

  private Intent intento(String cual) {
    switch (cual) {
      case "ajustes": return new Intent(Settings.ACTION_SETTINGS);
      case "wifi": return new Intent(Settings.ACTION_WIFI_SETTINGS);
      case "tailscale": return getPackageManager().getLaunchIntentForPackage("com.tailscale.ipn");
      case "navegador": return getPackageManager().getLaunchIntentForPackage("org.lineageos.jelly");
      case "otras": return new Intent().setComponent(new ComponentName("com.cyanogenmod.trebuchet", "com.android.launcher3.Launcher"));
      default: return null;
    }
  }

  private void abrir(String cual) {
    Intent i = intento(cual);
    try { startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
    catch (RuntimeException e) { Toast.makeText(this, "Esa app no está instalada", Toast.LENGTH_LONG).show(); }
  }

  // Atrás es la única tecla que sirve en esta tablet: siempre lleva al menú, y del menú de vuelta al panel.
  @Override public void onBackPressed() {
    if (menu.getVisibility() != View.VISIBLE) verMenu("JARVIS", "Atrás regresa al panel.");
    else if (!fallo && web.getProgress() == 100) verPanel();
  }

  // Si algo tapó la pantalla de la alarma, al volver al panel regresa.
  @Override protected void onResume() {
    super.onResume();
    if (!Avisos.visibles(this).isEmpty()) startService(new Intent(this, Timbre.class));
  }

  @Override protected void onDestroy() {
    reloj.removeCallbacksAndMessages(null);
    web.destroy();
    super.onDestroy();
  }

  @Override public void onWindowFocusChanged(boolean conFoco) {
    super.onWindowFocusChanged(conFoco);
    if (conFoco) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }
}
