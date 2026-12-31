package pl.laz94.astra;

import android.content.*;
import org.json.*;

/** Передає фоновий запис на інші телефони користувача (зашифровано, ключ лише в телефонах). */
final class Sync {

  private static volatile boolean busy, owe;
  private static volatile long tried, done;

  private static final long ROWS_EVERY = 600000,
    WEEK = 7 * 86400000L;
  private static final int MAX_ROWS = 600;
  private static volatile long rowsAt;

  private static boolean send(String topic, byte[] body) {
    boolean sent = false;
    for (String h : Mqtt.HUB)
      try {
        Mqtt.publish(h, topic, body);
        sent = true;
      } catch (java.io.IOException e) {
        android.util.Log.i("Astra", "sync " + h + ": " + e.getMessage());
      }
    return sent;
  }

  /** Журнал за тиждень, проріджений і стиснений: з нього інший телефон сам будує історію й поїздки. */
  private static String recentRows(Context c, long now) throws Exception {
    String[] all = Store.since(c, now - WEEK).split("\n");
    if (all.length < 2) return "";
    int every = (all.length + MAX_ROWS - 1) / MAX_ROWS;
    java.io.ByteArrayOutputStream packed = new java.io.ByteArrayOutputStream();
    try (java.util.zip.GZIPOutputStream z = new java.util.zip.GZIPOutputStream(packed)) {
      for (int i = (all.length - 1) % every; i < all.length; i += every) z.write(
        (all[i] + "\n").getBytes(java.nio.charset.StandardCharsets.UTF_8)
      );
    }
    String z = android.util.Base64.encodeToString(packed.toByteArray(), android.util.Base64.NO_WRAP);
    return new JSONObject().put("v", 1).put("z", z).toString();
  }

  /** Відправляє, якщо від останньої вдалої передачі минуло every мс; після невдачі пробує раз на хвилину. */
  static void go(Context x, long every) {
    final Context c = x.getApplicationContext();
    final String key = Link.prefs(c).getString("key", "");
    long now = System.currentTimeMillis();
    if (key.isEmpty() || busy || (!owe && now - done < every) || (now - tried < 50000 && every > 0)) return;
    busy = true;
    owe = true;
    tried = now;
    new Thread(() -> {
      try {
        JSONObject d = new JSONObject(Store.all(c));
        if (!d.has("last") && !d.has("cut")) {
          owe = false;
          return;
        }
        d.put("v", 1);
        double k = Double.parseDouble(Link.prefs(c).getString("scale", "1"));
        JSONArray s = d.optJSONArray("snaps");
        if (s != null && k != 1) for (int i = 0; i < s.length(); i++) s.getJSONObject(i).put(
          "v",
          Math.round(s.getJSONObject(i).getInt("v") * k)
        );
        String t = Mqtt.topic(key) + "bg";
        if (send(t, Mqtt.seal(key, d.toString()))) {
          done = System.currentTimeMillis();
          owe = false;
        }
        if (now - rowsAt > ROWS_EVERY || every == 0) {
          String rows = recentRows(c, now);
          if (!rows.isEmpty() && send(t + "r", Mqtt.seal(key, rows))) rowsAt = now;
        }
      } catch (Exception e) {
        android.util.Log.w("Astra", "sync", e);
      } finally {
        busy = false;
      }
    }, "astra-sync").start();
  }
}
