package pl.laz94.astra;

import java.util.*;
import org.json.*;

/** Нагадування про ТО й документи. Список готує сторінка, оболонка лише показує його у потрібний день. */
final class Reminders {

  private Reminders() {}

  /**
   * Тексти, час яких настав. Ключі показаних додаються в {@code sent}, тож кожне нагадування приходить один раз.
   *
   * @param list JSON-масив {@code [{k: ключ, x: текст, at: час у мс}]}
   */
  static List<String> due(String list, Set<String> sent, long now) {
    List<String> r = new ArrayList<>();
    try {
      JSONArray a = new JSONArray(list);
      for (int i = 0; i < a.length(); i++) {
        JSONObject o = a.getJSONObject(i);
        if (o.getLong("at") <= now && sent.add(o.getString("k"))) r.add(o.getString("x"));
      }
    } catch (JSONException ignored) {
      // пошкоджений список не має зупиняти фонове спостереження
    }
    return r;
  }
}
