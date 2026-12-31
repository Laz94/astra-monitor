package pl.laz94.astra;

import android.app.*;
import android.bluetooth.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import java.util.*;
import org.json.*;

/** Фонова служба: чекає на авто, стежить і надсилає сповіщення. Поки відкритий екран програми, поступається йому адаптером. */
public class Watch extends Service implements EngineMonitor.Out {

  static volatile boolean screen = false;
  static volatile Watch me;
  private Thread th;
  private volatile boolean quit;
  private volatile BluetoothSocket sock;
  private final Object bell = new Object();
  private volatile boolean hurry;
  private String shown = "";

  static boolean auto(Context c) {
    return Link.prefs(c).getBoolean("auto", true);
  }

  static void start(Context c, boolean now) {
    if (!auto(c) || !Link.allowed(c)) return;
    Watch w = me;
    if (w != null) {
      if (now) w.poke();
      return;
    }
    try {
      c.startForegroundService(new Intent(c, Watch.class));
    } catch (RuntimeException e) {
      android.util.Log.w("Astra", "start", e);
    }
  }

  static void stop(Context c) {
    c.stopService(new Intent(c, Watch.class));
  }

  static void setScreen(boolean on) {
    screen = on;
    Watch w = me;
    if (w == null) return;
    if (on) w.drop();
    else w.poke();
  }

  void poke() {
    synchronized (bell) {
      hurry = true;
      bell.notifyAll();
    }
  }

  void drop() {
    BluetoothSocket s = sock;
    if (s != null) try {
      s.close();
    } catch (Exception ignored) {}
  }

  private volatile android.speech.tts.TextToSpeech tts;
  private volatile boolean talk;

  /** Голос лише для того, що важливо за кермом. */
  private void say(String key, String title, String text) {
    if (
      !talk ||
      !Link.prefs(this).getBoolean("voice", true) ||
      !(key.equals("regen") || key.equals("hot") || key.equals("oil") || key.equals("test"))
    ) return;
    try {
      tts.speak(title + ". " + text, android.speech.tts.TextToSpeech.QUEUE_ADD, null, key);
    } catch (RuntimeException ignored) {}
  }

  private void remind() {
    int h = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
    if (h < 9 || h > 20) return;
    Set<String> sent = new HashSet<>(Link.prefs(this).getStringSet("sent", new HashSet<>()));
    List<String> l = Reminders.due(
      Link.prefs(this).getString("remind", "[]"),
      sent,
      System.currentTimeMillis()
    );
    if (l.isEmpty()) return;
    Link.prefs(this).edit().putStringSet("sent", sent).apply();
    event(
      "due",
      l.size() == 1 ? "Нагадування: " + l.get(0) : "Astra: пора подбати, пунктів " + l.size(),
      l.size() == 1 ? "Відкрий «Гараж», там деталі." : String.join(", ", l),
      false
    );
  }

  @Override
  public IBinder onBind(Intent i) {
    return null;
  }

  @Override
  public void onCreate() {
    super.onCreate();
    NotificationManager n = getSystemService(NotificationManager.class);
    NotificationChannel a = new NotificationChannel(
      "live",
      "Фонова робота",
      NotificationManager.IMPORTANCE_LOW
    );
    a.setShowBadge(false);
    NotificationChannel b = new NotificationChannel(
      "warn",
      "Регенерація та проблеми",
      NotificationManager.IMPORTANCE_HIGH
    );
    b.enableVibration(true);
    NotificationChannel t = new NotificationChannel(
      "trip",
      "Підсумок поїздки",
      NotificationManager.IMPORTANCE_LOW
    );
    NotificationChannel e = new NotificationChannel(
      "due",
      "ТО та документи",
      NotificationManager.IMPORTANCE_DEFAULT
    );
    n.createNotificationChannel(e);
    try {
      tts = new android.speech.tts.TextToSpeech(this, st -> {
        try {
          talk = st == 0 && tts != null && tts.setLanguage(new Locale("uk")) >= 0;
        } catch (RuntimeException ignored) {}
      });
    } catch (RuntimeException ignored) {}
    n.createNotificationChannel(a);
    n.createNotificationChannel(b);
    n.createNotificationChannel(t);
  }

  @Override
  public int onStartCommand(Intent i, int f, int id) {
    try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(
        1,
        note("live", "Astra Монітор", "Чекаю на авто", true),
        ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
      );
      else startForeground(1, note("live", "Astra Монітор", "Чекаю на авто", true));
    } catch (RuntimeException e) {
      android.util.Log.w("Astra", "fg", e);
      stopSelf();
      return START_NOT_STICKY;
    }
    me = this;
    if (th == null) {
      th = new Thread(this::loop, "astra-watch");
      th.start();
    }
    return START_STICKY;
  }

  @Override
  public void onDestroy() {
    quit = true;
    me = null;
    drop();
    if (th != null) th.interrupt();
    if (tts != null) tts.shutdown();
    super.onDestroy();
  }

  Notification note(String ch, String title, String text, boolean fixed) {
    PendingIntent p = PendingIntent.getActivity(
      this,
      0,
      new Intent(this, Main.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE
    );
    return new Notification.Builder(this, ch)
      .setSmallIcon(R.drawable.note)
      .setColor(0xFF4C9BFF)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(new Notification.BigTextStyle().bigText(text))
      .setContentIntent(p)
      .setOngoing(fixed)
      .setOnlyAlertOnce(fixed)
      .setShowWhen(!fixed)
      .setAutoCancel(!fixed)
      .build();
  }

  private void loop() {
    int far = 0;
    while (!quit) {
      boolean near = false;
      if (!screen) {
        BluetoothDevice d = Link.find(this);
        if (d != null) {
          PowerManager.WakeLock l = getSystemService(PowerManager.class).newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "astra:watch"
          );
          l.acquire(30000);
          try {
            sock = Link.open(d);
            near = true;
            if (!screen && !quit) {
              final PowerManager.WakeLock k = l;
              EngineMonitor c = new EngineMonitor(sock.getInputStream(), sock.getOutputStream(), this) {
                @Override
                int[] ask(String q) throws java.io.IOException {
                  k.acquire(30000);
                  return super.ask(q);
                }
              };
              c.run();
            }
          } catch (Exception e) {
            android.util.Log.i("Astra", "link: " + e.getMessage());
          } finally {
            drop();
            sock = null;
            if (l.isHeld()) l.release();
          }
          if (near && !screen) Sync.go(this, 0);
          if (!screen) live("Чекаю на авто");
        } else live(Link.allowed(this) ? "Увімкни Bluetooth і спар V-LINK" : "Немає дозволу на Bluetooth");
      }
      try {
        remind();
      } catch (RuntimeException e) {
        android.util.Log.w("Astra", "remind", e);
      }
      Sync.go(this, near ? 60000 : 21600000);
      far = near ? 0 : far + 1;
      synchronized (bell) {
        if (!hurry) try {
          bell.wait(screen ? 600000 : far > 10 ? 120000 : 45000);
        } catch (InterruptedException e) {
          if (quit) return;
        }
        if (hurry) {
          hurry = false;
          far = 0;
        }
      }
      ElmClient.nap(1500);
    }
  }

  // ---- EngineMonitor.Out
  @Override
  public void live(String t) {
    if (t.equals(shown) || quit) return;
    shown = t;
    try {
      getSystemService(NotificationManager.class).notify(1, note("live", "Astra Монітор", t, true));
    } catch (RuntimeException ignored) {}
  }

  @Override
  public void event(String key, String title, String text, boolean urgent) {
    getSystemService(NotificationManager.class).notify(
      key.hashCode(),
      note(key.equals("trip") || key.equals("due") ? key : "warn", title, text, false)
    );
    log(this, title);
    say(key, title, text);
  }

  static synchronized void log(Context c, String title) {
    try {
      JSONArray a = new JSONArray(Link.prefs(c).getString("log", "[]")),
        r = new JSONArray();
      r.put(new JSONObject().put("t", System.currentTimeMillis()).put("m", title));
      for (int i = 0; i < Math.min(29, a.length()); i++) r.put(a.get(i));
      Link.prefs(c).edit().putString("log", r.toString()).apply();
    } catch (JSONException ignored) {}
  }

  @Override
  public String get(String k) {
    return Link.prefs(this).getString("s_" + k, null);
  }

  @Override
  public void put(String k, String v) {
    Link.prefs(this)
      .edit()
      .putString("s_" + k, v)
      .apply();
  }

  @Override
  public List<String> plan() {
    List<String> r = new ArrayList<>();
    try {
      JSONArray a = new JSONArray(Link.prefs(this).getString("plan", "[]"));
      for (int i = 0; i < a.length(); i++) r.add(a.getString(i));
    } catch (JSONException ignored) {}
    return r;
  }

  interface Fill {
    void to(JSONObject o) throws JSONException;
  }

  static JSONObject obj(long t, Fill f) {
    JSONObject o = new JSONObject();
    try {
      o.put("t", t);
      f.to(o);
    } catch (JSONException e) {
      android.util.Log.w("Astra", "json", e);
    }
    return o;
  }

  @Override
  public void row(long t, Map<String, String> raw) {
    Store.row(this, obj(t, o -> o.put("d", new JSONObject(raw))));
    Sync.go(this, 55000);
  }

  @Override
  public void snap(long t, int soot) {
    Store.add(this, "snaps", obj(t, o -> o.put("v", soot)), 300);
  }

  @Override
  public void burn(long t, int km) {
    Store.add(this, "regs", obj(t, o -> o.put("km", km)), 60);
  }

  @Override
  public void trip(long t, long end, double sec, double km, int max, double liters) {
    Store.add(
      this,
      "trips",
      obj(t, o ->
        o
          .put("e", end)
          .put("s", Math.round(sec))
          .put("km", Math.round(km * 100) / 100.0)
          .put("l", Math.max(0, Math.round(liters * 100) / 100.0))
          .put("max", max)
          .put("fu", liters >= 0)
      ),
      100
    );
  }

  @Override
  public void faults(long t, List<String> stored, List<String> waiting) {
    Store.set(
      this,
      "dtc",
      obj(t, o -> {
        JSONArray a = new JSONArray();
        for (String c : stored) a.put(new JSONObject().put("c", c).put("k", "активна"));
        for (String c : waiting) a.put(new JSONObject().put("c", c).put("k", "очікує"));
        o.put("c", a);
      })
    );
  }

  @Override
  public boolean stop() {
    return quit || screen;
  }
}
