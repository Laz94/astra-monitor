package pl.laz94.astra;

import java.io.IOException;
import java.util.*;

/**
 * Автоматична діагностика на ходу: чи виконують вузли команди блока і чи прогрівається двигун.
 * Порівнюємо наказ із результатом, тому заводські таблиці не потрібні. Ті самі межі, що у web/src/core/blackbox.ts.
 */
final class Diagnosis {

  interface Reader {
    int[] read(String code) throws IOException;
  }

  /** Одиничний ривок нічого не доводить: судимо за медіаною стількох вимірів. */
  static final int ENOUGH = 12;
  static final long REPEAT = 3 * 86400000L;
  private static final double BOOST_KPA = 30,
    EGR_PERCENT = 15,
    CHARGE_VOLTS = 1;

  long warmAfter = 20 * 60000L;
  private final EngineMonitor.Out out;
  private final Map<String, List<Double>> gaps = new HashMap<>();
  private long started = 0;
  private int cold = 0;

  Diagnosis(EngineMonitor.Out out) {
    this.out = out;
  }

  void check(Reader car, double rpm, int speed, int[] coolant, long wall) throws IOException {
    if (started == 0) started = wall;
    int[] load = car.read("0104");
    if (rpm > 1600 && load != null && load.length > 0 && load[0] > 127) {
      int[] want = car.read("22328A"),
        real = car.read("010B");
      if (has(want, 2) && has(real, 1)) judge(
        "boost",
        word(want) / 100.0 - real[0],
        BOOST_KPA,
        wall,
        "Турбіна не дотягує до заданого тиску",
        "Під навантаженням бракує близько %.0f кПа. Почни з патрубків і хомутів інтеркулера."
      );
    }
    int[] egr = car.read("012C"),
      valve = car.read("221152");
    if (has(egr, 1) && has(valve, 1)) judge(
      "egr",
      (Math.abs(egr[0] - valve[0]) * 100) / 255.0,
      EGR_PERCENT,
      wall,
      "Клапан EGR не виконує команду",
      "Положення відрізняється від заданого приблизно на %.0f %%. Часта причина нагар або роз'єм."
    );
    int[] target = car.read("221C47"),
      volt = car.read("0142");
    if (has(target, 1) && has(volt, 2)) judge(
      "charge",
      target[0] / 10.0 - word(volt) / 1000.0,
      CHARGE_VOLTS,
      wall,
      "Напруга нижча, ніж просить блок",
      "Бракує близько %.1f В. Перевір клеми, масу, ремінь і генератор."
    );
    // термостат судимо лише в русі: на холостому взимку дизель законно холоне
    boolean isCold = has(coolant, 1) && coolant[0] - 40 < 72 && speed > 40 && wall - started > warmAfter;
    cold = isCold ? cold + 1 : 0;
    if (cold >= ENOUGH) say(
      "thermostat",
      "Двигун не прогрівається",
      "Після тривалої їзди лише " + (coolant[0] - 40) + " °C. Схоже на термостат: росте витрата й частішають випали.",
      wall
    );
  }

  private static boolean has(int[] b, int n) {
    return b != null && b.length >= n;
  }

  private static int word(int[] b) {
    return b[0] * 256 + b[1];
  }

  private void judge(String id, double gap, double limit, long wall, String title, String text) {
    List<Double> list = gaps.computeIfAbsent(id, k -> new ArrayList<>());
    list.add(gap);
    if (list.size() > 60) list.remove(0);
    if (list.size() < ENOUGH) return;
    List<Double> sorted = new ArrayList<>(list);
    Collections.sort(sorted);
    double middle = sorted.get(sorted.size() / 2);
    if (middle > limit) say(id, title, String.format(new Locale("uk"), text, middle), wall);
  }

  /** Про те саме нагадуємо не частіше, ніж раз на три дні. */
  private void say(String id, String title, String text, long wall) {
    String last = out.get("diag_" + id);
    try {
      if (last != null && wall - Long.parseLong(last) < REPEAT) return;
    } catch (NumberFormatException ignored) {}
    out.put("diag_" + id, "" + wall);
    out.event("diag_" + id, title, text, true);
  }
}
