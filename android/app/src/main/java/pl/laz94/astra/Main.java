package pl.laz94.astra;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class Main extends Activity {

  /** Доступна тестам на пристрої */
  WebView web;
  private ValueCallback<Uri[]> pick;
  private volatile BluetoothSocket sock;
  private final ExecutorService tx = Executors.newSingleThreadExecutor();

  @Override
  protected void onCreate(Bundle b) {
    super.onCreate(b);
    web = new WebView(this);
    web.setBackgroundColor(0xFF07090D);
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setTextZoom(100);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    final WebAssets assets = new WebAssets(getAssets());
    web.setWebViewClient(
      new WebViewClient() {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
          if (WebAssets.owns(r.getUrl())) return false; // мости до Bluetooth бачить лише власна сторінка програми
          if ("https".equals(r.getUrl().getScheme())) try {
            startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl()));
          } catch (ActivityNotFoundException ignored) {}
          return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
          return assets.serve(r);
        }
      }
    );
    // попередні версії вантажили сторінку з сайту й лишили у WebView свого service worker
    ServiceWorkerController.getInstance().setServiceWorkerClient(
      new ServiceWorkerClient() {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) {
          return assets.serve(r);
        }
      }
    );
    web.setWebChromeClient(
      new WebChromeClient() {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
          if (pick != null) pick.onReceiveValue(null);
          pick = cb;
          try {
            startActivityForResult(p.createIntent(), 7);
            return true;
          } catch (ActivityNotFoundException e) {
            pick = null;
            return false;
          }
        }
      }
    );
    web.addJavascriptInterface(new Bridge(), "AstraNative");
    web.loadUrl(WebAssets.HOME + link(getIntent()));
    List<String> ask = new ArrayList<>();
    if (Build.VERSION.SDK_INT >= 31) ask.add(Manifest.permission.BLUETOOTH_CONNECT);
    if (Build.VERSION.SDK_INT >= 33) ask.add(Manifest.permission.POST_NOTIFICATIONS);
    for (Iterator<String> i = ask.iterator(); i.hasNext(); ) if (
      checkSelfPermission(i.next()) == android.content.pm.PackageManager.PERMISSION_GRANTED
    ) i.remove();
    if (!ask.isEmpty()) requestPermissions(ask.toArray(new String[0]), 1);
  }

  /** Посилання astra://garage/#g=… зі сторінки в браузері: лише дані гаража, програма перевіряє їх сама. */
  private static String link(Intent i) {
    String s = i == null || i.getData() == null ? "" : i.getDataString();
    if (!s.startsWith("astra://garage")) return "";
    int h = s.indexOf('#');
    String f = h < 0 ? "" : s.substring(h);
    return f.matches("#(g=[\\w-]+|add=[^\"'<>\\\\\\s]+)") ? f : "";
  }

  @Override
  protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    String f = link(i);
    if (!f.isEmpty()) web.evaluateJavascript(
      "window.amLink&&amLink(" + org.json.JSONObject.quote(f) + ")",
      null
    );
  }

  @Override
  public void onRequestPermissionsResult(int c, String[] p, int[] g) {
    super.onRequestPermissionsResult(c, p, g);
    Watch.start(this, false);
  }

  @Override
  protected void onActivityResult(int c, int r, Intent d) {
    super.onActivityResult(c, r, d);
    if (c == 7 && pick != null) {
      pick.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r, d));
      pick = null;
    }
  }

  @Override
  protected void onStart() {
    super.onStart();
    Watch.setScreen(true);
    Watch.start(this, false);
    js("resume", "");
  }

  @Override
  protected void onStop() {
    super.onStop();
    drop();
    js("close", "");
    Watch.setScreen(false);
  }

  @Override
  protected void onDestroy() {
    drop();
    tx.shutdownNow();
    web.destroy();
    super.onDestroy();
  }

  @Override
  public void onBackPressed() {
    web.evaluateJavascript("window.amBack?amBack():0", v -> {
      if (!"1".equals(v)) moveTaskToBack(true);
    });
  }

  void js(String type, String data) {
    runOnUiThread(() -> {
      if (!isDestroyed()) web.evaluateJavascript(
        "window.amN&&amN(" + JSONObject.quote(type) + "," + JSONObject.quote(data) + ")",
        null
      );
    });
  }

  void drop() {
    BluetoothSocket s = sock;
    sock = null;
    if (s != null) try {
      s.close();
    } catch (IOException ignored) {}
  }

  final class Bridge {

    @JavascriptInterface
    public void connect() {
      new Thread(() -> {
        drop();
        ElmClient.nap(400);
        if (!Link.allowed(Main.this)) {
          js(
            "fail",
            "Дозволь програмі «Пристрої поблизу»: Налаштування → Програми → Astra Монітор → Дозволи."
          );
          return;
        }
        BluetoothAdapter a = Link.bt(Main.this);
        if (a == null || !a.isEnabled()) {
          js("fail", "Увімкни Bluetooth на телефоні.");
          return;
        }
        BluetoothDevice d = Link.find(Main.this);
        if (d == null) {
          js(
            "fail",
            "Серед спарених пристроїв немає V-LINK. Спар його в налаштуваннях Bluetooth, PIN 1234 або 0000."
          );
          return;
        }
        BluetoothSocket s;
        try {
          s = Link.open(d);
        } catch (Exception e) {
          js("fail", "Адаптер не відповів. Перевір, що він у роз'ємі, а Car Scanner і OPL Monitor закриті.");
          return;
        }
        sock = s;
        String n = Link.name(d);
        js("open", n);
        byte[] buf = new byte[1024];
        try {
          InputStream in = s.getInputStream();
          int k;
          while ((k = in.read(buf)) > 0) js("data", new String(buf, 0, k, "ISO-8859-1"));
        } catch (IOException ignored) {}
        if (sock == s) {
          drop();
          js("close", "");
        }
      }, "astra-ui").start();
    }

    @JavascriptInterface
    public void write(String t) {
      BluetoothSocket s = sock;
      if (s != null) tx.execute(() -> {
        try {
          s.getOutputStream().write(t.getBytes("US-ASCII"));
        } catch (IOException ignored) {}
      });
    }

    @JavascriptInterface
    public void close() {
      drop();
    }

    @JavascriptInterface
    public void keep(boolean on) {
      runOnUiThread(() -> {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      });
    }

    @JavascriptInterface
    public boolean auto() {
      return Watch.auto(Main.this);
    }

    @JavascriptInterface
    public void setAuto(boolean on) {
      Link.prefs(Main.this).edit().putBoolean("auto", on).apply();
      if (on) Watch.start(Main.this, false);
      else Watch.stop(Main.this);
    }

    @JavascriptInterface
    public String log() {
      return Link.prefs(Main.this).getString("log", "[]");
    }

    // фоновий запис
    @JavascriptInterface
    public String bg() {
      return Store.all(Main.this);
    }

    @JavascriptInterface
    public String bgLog() {
      return Store.log(Main.this);
    }

    /** Рядки фонового журналу, новіші за час у мс. */
    @JavascriptInterface
    public String bgSince(String time) {
      try {
        return Store.since(Main.this, Long.parseLong(time));
      } catch (NumberFormatException e) {
        return "";
      }
    }

    /** Показники, зчитані відкритою програмою, поки служба віддала їй адаптер. */
    @JavascriptInterface
    public void row(String json) {
      try {
        Store.row(Main.this, new JSONObject(json));
      } catch (JSONException e) {
        android.util.Log.w("Astra", "row", e);
      }
    }

    @JavascriptInterface
    public void bgClear() {
      Store.clear(Main.this);
    }

    /** Знайдені у фоні приховані коди: «позиція;час завершення;КОД=БАЙТИ,…» */
    @JavascriptInterface
    public String found() {
      return Link.prefs(Main.this).getString("s_found", "");
    }

    @JavascriptInterface
    public void plan(String codes) {
      Link.prefs(Main.this).edit().putString("plan", codes).apply();
    }

    @JavascriptInterface
    public void setDist(int km) {
      Link.prefs(Main.this)
        .edit()
        .putString("s_dist", "" + km)
        .apply();
    }

    @JavascriptInterface
    public String getDist() {
      return Link.prefs(Main.this).getString("s_dist", "");
    }

    @JavascriptInterface
    public void setSync(String key) {
      Link.prefs(Main.this).edit().putString("key", key).apply();
    }

    @JavascriptInterface
    public void remind(String list) {
      Link.prefs(Main.this).edit().putString("remind", list).apply();
    }

    @JavascriptInterface
    public void voice(boolean on) {
      Link.prefs(Main.this).edit().putBoolean("voice", on).apply();
    }

    @JavascriptInterface
    public void scale(String k) {
      Link.prefs(Main.this).edit().putString("scale", k).apply();
    }

    @JavascriptInterface
    public String save(String name, String text) {
      byte[] b = text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
      try {
        if (Build.VERSION.SDK_INT >= 29) {
          ContentValues v = new ContentValues();
          v.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name);
          v.put(
            android.provider.MediaStore.MediaColumns.MIME_TYPE,
            name.endsWith(".csv") ? "text/csv" : "application/octet-stream"
          );
          v.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
          Uri u = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
          if (u == null) return "";
          try (OutputStream o = getContentResolver().openOutputStream(u)) {
            o.write(b);
          }
          return "Завантаження/" + name;
        }
        File f = new File(getExternalFilesDir(null), name);
        try (OutputStream o = new FileOutputStream(f)) {
          o.write(b);
        }
        return f.getPath();
      } catch (IOException | RuntimeException e) {
        android.util.Log.w("Astra", "save", e);
        return "";
      }
    }

    /** Версія застосунку. Її наявність каже сторінці, що всі файли їдуть усередині. */
    @JavascriptInterface
    public String version() {
      return BuildConfig.VERSION_NAME;
    }

    @JavascriptInterface
    public String devices() {
      JSONArray r = new JSONArray();
      try {
        if (Link.allowed(Main.this)) {
          BluetoothAdapter a = Link.bt(Main.this);
          BluetoothDevice f = Link.find(Main.this);
          if (a != null) for (BluetoothDevice d : a.getBondedDevices())
            r.put(
              new JSONObject()
                .put("n", d.getName())
                .put("a", d.getAddress())
                .put("on", f != null && f.getAddress().equals(d.getAddress()))
            );
        }
      } catch (JSONException | SecurityException ignored) {}
      return r.toString();
    }

    @JavascriptInterface
    public void choose(String mac) {
      Link.prefs(Main.this).edit().putString("mac", mac).apply();
    }

    @JavascriptInterface
    public boolean free() {
      return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
    }

    @JavascriptInterface
    public void battery() {
      go(
        new Intent(
          Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
          Uri.parse("package:" + getPackageName())
        )
      );
    }

    @JavascriptInterface
    public void settings() {
      go(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    }

    @JavascriptInterface
    public void test() {
      Watch w = Watch.me;
      if (w != null) w.event(
        "test",
        "Перевірка сповіщень",
        "Так виглядатиме попередження про регенерацію або проблему.",
        true
      );
      else js("toast", "Спершу ввімкни автопідключення і дозволи");
    }

    @JavascriptInterface
    public void copy(String t) {
      runOnUiThread(() ->
        getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Astra", t))
      );
    }

    private void go(Intent i) {
      runOnUiThread(() -> {
        try {
          startActivity(i);
        } catch (RuntimeException e) {
          js("toast", "Відкрий налаштування програми вручну");
        }
      });
    }
  }
}
