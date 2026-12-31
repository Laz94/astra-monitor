package pl.laz94.astra;

import android.content.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.json.*;

/** Фоновий запис: bg.json (поїздки, сажа, регенерації, помилки, останні показники) і bg.log (усі датчики двічі на хвилину). Лише в пам'яті телефона. */
final class Store {

  private static final long MAX = 6000000;
  private static JSONObject d;

  private static File f(Context c, String n) {
    return new File(c.getFilesDir(), n);
  }

  private static String text(File f) {
    try {
      return f.exists() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : "";
    } catch (IOException e) {
      return "";
    }
  }

  private static JSONObject get(Context c) {
    if (d == null) try {
      d = new JSONObject(text(f(c, "bg.json")));
    } catch (JSONException e) {
      d = new JSONObject();
    }
    return d;
  }

  private static void save(Context c) {
    try {
      File t = f(c, "bg.tmp");
      Files.write(t.toPath(), get(c).toString().getBytes(StandardCharsets.UTF_8));
      Files.move(t.toPath(), f(c, "bg.json").toPath(), StandardCopyOption.REPLACE_EXISTING);
    } catch (IOException e) {
      android.util.Log.w("Astra", "save", e);
    }
  }

  /** Додає запис у список; запис із тим самим t оновлює. */
  static synchronized void add(Context c, String list, JSONObject o, int max) {
    try {
      JSONArray a = get(c).optJSONArray(list),
        r = new JSONArray();
      if (a == null) a = new JSONArray();
      for (int i = Math.max(0, a.length() - max + 1); i < a.length(); i++) if (
        a.getJSONObject(i).optLong("t") != o.optLong("t")
      ) r.put(a.get(i));
      r.put(o);
      get(c).put(list, r);
      save(c);
    } catch (JSONException e) {
      android.util.Log.w("Astra", "add", e);
    }
  }

  static synchronized void set(Context c, String k, JSONObject o) {
    try {
      get(c).put(k, o);
      save(c);
    } catch (JSONException e) {
      android.util.Log.w("Astra", "set", e);
    }
  }

  static synchronized String all(Context c) {
    return get(c).toString();
  }

  static synchronized void row(Context c, JSONObject o) {
    set(c, "last", o);
    File l = f(c, "bg.log");
    try {
      if (l.length() > MAX) Files.move(
        l.toPath(),
        f(c, "bg.old").toPath(),
        StandardCopyOption.REPLACE_EXISTING
      );
      Files.write(
        l.toPath(),
        (o + "\n").getBytes(StandardCharsets.UTF_8),
        StandardOpenOption.CREATE,
        StandardOpenOption.APPEND
      );
    } catch (IOException e) {
      android.util.Log.w("Astra", "row", e);
    }
  }

  static synchronized String log(Context c) {
    return text(f(c, "bg.old")) + text(f(c, "bg.log"));
  }

  /** Рядки журналу, новіші за {@code after}. Кожен починається з {@code {"t":час,}. */
  static synchronized String since(Context c, long after) {
    StringBuilder r = new StringBuilder();
    for (String name : new String[] { "bg.old", "bg.log" }) {
      File l = f(c, name);
      if (!l.exists() || l.lastModified() <= after) continue;
      try (BufferedReader in = Files.newBufferedReader(l.toPath(), StandardCharsets.UTF_8)) {
        for (String s = in.readLine(); s != null; s = in.readLine()) if (time(s) > after) r.append(s).append(
          '\n'
        );
      } catch (IOException e) {
        android.util.Log.w("Astra", "since", e);
      }
    }
    return r.toString();
  }

  private static long time(String row) {
    int from = row.indexOf("\"t\":") + 4,
      to = row.indexOf(',', from);
    try {
      return from < 4 || to < 0 ? 0 : Long.parseLong(row.substring(from, to).trim());
    } catch (NumberFormatException e) {
      return 0;
    }
  }

  static synchronized void clear(Context c) {
    d = new JSONObject();
    try {
      d.put("cut", System.currentTimeMillis());
    } catch (JSONException ignored) {}
    for (String n : new String[] { "bg.json", "bg.log", "bg.old" }) f(c, n).delete();
    Link.prefs(c).edit().remove("s_trip").remove("s_burns").remove("s_dist").apply();
    save(c);
  }
}
