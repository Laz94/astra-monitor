package pl.laz94.astra;

import android.content.*;
import org.json.*;

/** Передає фоновий запис на інші телефони користувача (зашифровано, ключ лише в телефонах). */
final class Sync {

  private static volatile boolean busy, owe;
  private static volatile long tried, done;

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
        byte[] p = Mqtt.seal(key, d.toString());
        for (String h : Mqtt.HUB)
          try {
            Mqtt.publish(h, t, p);
            done = System.currentTimeMillis();
            owe = false;
          } catch (java.io.IOException e) {
            android.util.Log.i("Astra", "sync " + h + ": " + e.getMessage());
          }
      } catch (Exception e) {
        android.util.Log.w("Astra", "sync", e);
      } finally {
        busy = false;
      }
    }, "astra-sync").start();
  }
}
