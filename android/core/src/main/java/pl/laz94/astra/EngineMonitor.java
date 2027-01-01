package pl.laz94.astra;

import java.io.*;
import java.util.*;

/**
 * Фонове спостереження за двигуном: поїздки, сажа, регенерації, помилки й попередження.
 * Без Android-класів, тому вся логіка перевіряється звичайними тестами. Лише команди читання.
 */
public class EngineMonitor extends ElmClient {

  public interface Out {
    void event(String key, String title, String text, boolean urgent);
    void live(String text);
    String get(String k);
    void put(String k, String v);
    boolean stop();
    // запис у фоні: усе, що прочитано, лишається в пам'яті телефона
    List<String> plan();
    void row(long t, Map<String, String> raw);
    void snap(long t, int soot);
    void burn(long t, int km);
    /** @param liters витрачене пальне або -1, якщо авто не дає його порахувати */
    void trip(long t, long end, double sec, double km, int max, double liters);
    void faults(long t, List<String> stored, List<String> waiting);
  }

  public static final int ASLEEP = 0,
    ENGINE_OFF = 1,
    STOPPED = 2,
    SILENT = 3;
  final Out out;
  final Diagnosis diagnosis;
  public long pause = 5000,
    offAfter = 60000,
    step = 350,
    rowEvery = 30000,
    snapEvery = 600000;

  public EngineMonitor(InputStream in, OutputStream os, Out out) {
    super(in, os);
    this.out = out;
    diagnosis = new Diagnosis(out);
  }

  // ---- запис
  final Map<String, String> raw = new TreeMap<>();
  final Map<String, Integer> dead = new HashMap<>();
  int at = 0;
  long tT = 0,
    tEnd = 0,
    vAt = 0,
    rowAt = 0,
    snapAt = 0;
  double tS = 0,
    tKm = 0,
    vPrev = 0,
    tFuel = 0,
    tFuelS = 0;
  int tMax = 0,
    lastSoot = -1;
  boolean fresh = false;

  /** Питає блок і запам'ятовує сиру відповідь для журналу. */
  int[] read(String c) throws IOException {
    int[] b = ask(c);
    if (b == null || b.length == 0) {
      dead.merge(c, 1, Integer::sum);
      return null;
    }
    dead.remove(c);
    StringBuilder h = new StringBuilder();
    for (int x : b) h.append(String.format("%02X", x));
    raw.put(c, h.toString());
    return b;
  }

  /** Кілька наступних датчиків зі списку: за хвилину проходить усі. Коди, на які блок мовчить, пропускає. */
  void sweep(List<String> plan, int n) throws IOException {
    for (int tries = 0; n > 0 && tries < plan.size() && !out.stop(); tries++) {
      String c = plan.get(at++ % plan.size());
      if (!c.matches("(01|1A)[0-9A-F]{2}|22[0-9A-F]{4}") || dead.getOrDefault(c, 0) >= 3) continue; // лише команди читання
      read(c);
      n--;
    }
  }

  // ---- пошук прихованих даних: по кілька кодів на кожній зупинці, поки не пройде всі
  static final int[] SCAN_BLOCKS = { 0x20, 0x30, 0x32, 0x33, 0x23, 0x11, 0x15, 0x16, 0x1C };
  static final int SCAN_SIZE = SCAN_BLOCKS.length * 256;
  static final long SCAN_AGAIN = 7 * 86400000L;
  final Map<String, String> found = new TreeMap<>();
  int scanAt = -1;
  long scanEnd = 0;

  void loadScan() {
    scanAt = 0;
    String s = out.get("found");
    if (s == null) return;
    try {
      String[] x = s.split(";", -1);
      scanAt = Integer.parseInt(x[0]);
      scanEnd = Long.parseLong(x[1]);
      for (String y : x[2].split(",")) if (y.contains("=")) found.put(y.split("=")[0], y.split("=")[1]);
    } catch (RuntimeException e) {
      scanAt = 0;
    }
  }

  void saveScan() {
    if (scanAt < 0) return;
    StringBuilder s = new StringBuilder().append(scanAt).append(";").append(scanEnd).append(";");
    for (Map.Entry<String, String> e : found.entrySet()) s.append(e.getKey()).append("=").append(e.getValue()).append(",");
    out.put("found", s.toString());
  }

  /** Лише читання і лише коли авто стоїть: на ходу шина потрібна датчикам. */
  void explore(int n, long wall) throws IOException {
    if (scanAt < 0) loadScan();
    if (scanAt >= SCAN_SIZE) {
      if (wall - scanEnd < SCAN_AGAIN) return;
      scanAt = 0;
    }
    for (; n > 0 && scanAt < SCAN_SIZE && !out.stop(); n--) {
      String c = String.format("22%02X%02X", SCAN_BLOCKS[scanAt / 256], scanAt % 256);
      int[] b = ask(c);
      scanAt++;
      if (b == null || b.length == 0) continue;
      StringBuilder h = new StringBuilder();
      for (int x : b) h.append(String.format("%02X", x));
      found.put(c, h.toString());
    }
    if (scanAt >= SCAN_SIZE) {
      scanEnd = wall;
      saveScan();
    }
  }

  void loadTrip(long wall) {
    tT = wall;
    tEnd = wall;
    tS = tKm = tFuel = tFuelS = 0;
    tMax = 0;
    vAt = 0;
    String o = out.get("trip");
    if (o == null) return;
    try {
      String[] x = o.split(";");
      long e = Long.parseLong(x[1]);
      if (wall - e < 300000 && wall >= e) {
        tT = Long.parseLong(x[0]);
        tS = Double.parseDouble(x[2]);
        tKm = Double.parseDouble(x[3]);
        tMax = Integer.parseInt(x[4]);
        if (x.length > 6) {
          tFuel = Double.parseDouble(x[5]);
          tFuelS = Double.parseDouble(x[6]);
        }
      }
    } catch (RuntimeException ignored) {}
  }

  void saveTrip() {
    if (tT == 0) return;
    out.put("trip", tT + ";" + tEnd + ";" + tS + ";" + tKm + ";" + tMax + ";" + tFuel + ";" + tFuelS);
    // якщо витрата була відома лише частину дороги, чесніше не показувати нічого
    if (tKm > .2) out.trip(tT, tEnd, tS, tKm, tMax, tFuelS > tS * .9 ? tFuel : -1);
  }

  /**
   * Витрата пального, л/год. Беремо готову з блока, інакше рахуємо з маси повітря й лямбди.
   *
   * @return -1, якщо авто не дає ні того, ні іншого
   */
  double fuelRate() throws IOException {
    int[] b = alive("015E");
    if (b != null && b.length > 1) return w(b, 0) / 20.0;
    int[] air = alive("0110");
    if (air == null || air.length < 2) return -1;
    int[] mix = alive("0134");
    if (mix == null) mix = alive("0124");
    if (mix == null || mix.length < 2) return -1;
    double lambda = (w(mix, 0) * 2) / 65536.0;
    if (lambda < .5) return -1;
    if (lambda > 1.98) return 0; // накат: пальне не подається
    return ((w(air, 0) / 100.0) * 3600) / (lambda * AIR_TO_FUEL * DIESEL_GRAMS);
  }

  private static final double AIR_TO_FUEL = 14.5,
    DIESEL_GRAMS = 835;

  /** Читає код, доки блок на нього відповідає. */
  private int[] alive(String c) throws IOException {
    return dead.getOrDefault(c, 0) >= 3 ? null : read(c);
  }

  void flush(long wall) {
    if (!raw.isEmpty()) out.row(wall, raw);
    saveScan();
    saveTrip();
  }

  void endTrip() {
    if (tT == 0) return;
    flush(tEnd);
    if (lastSoot >= 0) out.snap(tEnd, lastSoot);
    if (tKm > .5 && !out.stop()) {
      String d = out.get("dtc");
      out.event(
        "trip",
        String.format(new Locale("uk"), "Поїздку записано: %.1f км", tKm),
        Math.round(tS / 60) +
          " хв" +
          (lastSoot >= 0 ? ", сажа " + lastSoot + "%" : "") +
          (d == null ? "" : d.isEmpty() ? ", помилок немає" : ", помилки: " + d),
        false
      );
    }
    tT = 0;
    raw.clear();
  }

  void burned(int km, int now, boolean seen) {
    out.burn(System.currentTimeMillis(), km);
    if (!seen) return;
    String o = out.get("burns");
    List<String> l = new ArrayList<>();
    if (o != null && !o.isEmpty()) l.addAll(Arrays.asList(o.split(",")));
    l.add("" + km);
    while (l.size() > 3) l.remove(0);
    out.put("burns", String.join(",", l));
    int sum = 0;
    for (String x : l) sum += Integer.parseInt(x);
    if (l.size() == 3 && sum / 3 < 200) out.event(
      "often",
      "DPF: регенерації зачасті",
      "Останні три через " +
        String.join(", ", l) +
        " км. Варто перевірити датчик тиску DPF, EGR і форсунки та рівень оливи.",
      false
    );
  }

  /** Слухає шину, нічого в неї не надсилаючи: так авто, що стоїть, не будиться. */
  boolean busAlive() throws IOException {
    while (in.available() > 0) in.read();
    send("ATMA");
    nap(500);
    send("");
    String t = until(2500);
    while (in.available() > 0) in.read();
    nap(60);
    while (in.available() > 0) in.read();
    if (t == null) return false;
    if (t.contains("BUFFER")) return true;
    for (String l : t.split("[\r\n]+")) if (l.replace(" ", "").matches("[0-9A-F]{5,}")) return true;
    return false;
  }

  TreeSet<String> codes(String m) throws IOException {
    TreeSet<String> all = new TreeSet<>();
    int k = Integer.parseInt(m, 16) + 64;
    for (int[] b : parse(cmd(m, 4000)))
      if (b.length > 2 && b[0] == k) for (int i = 2; i + 1 < b.length && i < 2 + b[1] * 2; i += 2) if (
        b[i] != 0 || b[i + 1] != 0
      ) all.add(code(b[i], b[i + 1]));
    return all;
  }

  void faults() throws IOException {
    int[] s = ask("0101");
    if (s == null || s.length == 0) return;
    int n = s[0] & 127;
    TreeSet<String> now = n > 0 ? codes("03") : new TreeSet<>(),
      wait = codes("07");
    wait.removeAll(now);
    String set = String.join(", ", now);
    if (n > 0 && set.isEmpty()) set = "кодів: " + n;
    if (n == 0 || !now.isEmpty()) out.faults(
      System.currentTimeMillis(),
      new ArrayList<>(now),
      new ArrayList<>(wait)
    );
    String old = out.get("dtc"),
      soon = String.join(", ", wait),
      was = out.get("dtc7");
    if (old == null || !set.equals(old)) {
      out.put("dtc", set);
      if (!set.isEmpty()) out.event(
        "dtc",
        "Помилка двигуна: " + set,
        ((s[0] & 128) != 0 ? "Горить Check Engine. " : "") +
          "Відкрий «Помилки» в Astra Монітор, там є пояснення.",
        true
      );
    }
    if (!soon.equals(was == null ? "" : was)) {
      out.put("dtc7", soon);
      if (!soon.isEmpty()) out.event(
        "dtc7",
        "Можлива помилка: " + soon,
        "Блок її помітив, але ще не підтвердив. Якщо повториться, збережеться як помилка.",
        false
      );
    }
  }

  public int run() throws IOException {
    try {
      return watch();
    } finally {
      endTrip();
    }
  }

  int watch() throws IOException {
    if (cmd("ATZ", 4000) == null) return SILENT;
    for (String c : new String[] {
      "ATE0",
      "ATL0",
      "ATS0",
      "ATH1",
      "ATCAF1",
      "ATAR",
      "ATAT1",
      "ATSP6",
      "ATSH7E0",
    })
      if (cmd(c, 2000) == null) return SILENT;
    if (!busAlive()) return ASLEEP;
    int reg = 0,
      miss = 0,
      lowV = 0,
      dist = -1,
      rest = 0;
    boolean first = true,
      oil = false,
      flat = false,
      hot = false,
      full = false,
      weak = false,
      ran = false;
    long zero = 0,
      dtcAt = 0,
      chkAt = 0;
    List<String> plan = out.plan();
    try {
      dist = Integer.parseInt(out.get("dist"));
    } catch (RuntimeException ignored) {}
    while (!out.stop()) {
      int[] b = read("010C");
      if (b == null) {
        if (++miss >= 3) {
          if (reg > 0 && ran) cut();
          return ASLEEP;
        }
        nap(1000);
        continue;
      }
      miss = 0;
      double rpm = w(b, 0) / 4.0;
      long now = System.nanoTime() / 1000000L;
      if (rpm < 300) {
        if (zero == 0) {
          zero = now;
          if (reg > 0 && ran) {
            cut();
            reg = 0;
          }
        }
        if (now - zero > offAfter) return ENGINE_OFF;
        vAt = 0;
        int[] q = ask("0142");
        rest = q != null && q.length > 1 && w(q, 0) < 11800 ? rest + 1 : 0;
        if (rest >= 5 && !flat) {
          flat = true;
          out.event(
            "volt",
            "Акумулятор слабкий",
            String.format(new Locale("uk"), "%.1f В із заглушеним двигуном.", w(q, 0) / 1000.0),
            true
          );
        }
        out.live("Запалювання ввімкнене, двигун не працює");
        nap(Math.min(pause, 3000));
        continue;
      }
      zero = 0;
      ran = true;
      long wall = System.currentTimeMillis();
      if (tT == 0) {
        loadTrip(wall);
        rowAt = now;
      }
      int[] sp = read("010D");
      now = System.nanoTime() / 1000000L;
      wall = System.currentTimeMillis();
      if (sp != null) {
        double h = vAt == 0 ? 0 : Math.min(10000, now - vAt) / 1000.0;
        tS += h;
        tKm += (((vPrev + sp[0]) / 2) * h) / 3600;
        vPrev = sp[0];
        tMax = Math.max(tMax, sp[0]);
        vAt = now;
        double rate = fuelRate();
        if (rate >= 0) {
          tFuel += (rate * h) / 3600;
          tFuelS += h;
        }
      }
      tEnd = wall;
      if (now - rowAt >= rowEvery) {
        rowAt = now;
        flush(wall);
      }
      if (chkAt != 0 && now - chkAt < pause) {
        sweep(plan, 3);
        if (sp != null && sp.length > 0 && sp[0] == 0) explore(2, wall);
        nap(step);
        continue;
      }
      chkAt = now;
      StringBuilder t = new StringBuilder();
      int[] soot = read("22336A"),
        km = read("223039"),
        st = read("2220FA"), // потрібна
        stage = read("2220F2"), // йде, етап 1–4
        c = read("0105"),
        v = read("0142"),
        o = read("015C");
      if (soot != null) {
        lastSoot = soot[0];
        if (snapAt == 0 || now - snapAt >= snapEvery) {
          snapAt = now;
          out.snap(wall, soot[0]);
        }
      }
      if (soot != null) t.append("Сажа ").append(soot[0]).append("%");
      if (c != null) t.append(t.length() > 0 ? ", " : "")
        .append(c[0] - 40)
        .append(" °C");
      if (v != null && v.length > 1) t.append(t.length() > 0 ? ", " : "").append(
        String.format(new Locale("uk"), "%.1f В", w(v, 0) / 1000.0)
      );

      // регенерація
      boolean burns = stage != null && stage[0] >= 1 && stage[0] <= 4,
        want = burns || (st != null && (st[0] & 1) == 1),
        done = false;
      if (km != null && km.length > 1) {
        int d = w(km, 0);
        if (dist > 30 && d < dist - 25) {
          done = true;
          burned(dist, d, !first);
        }
        if (d != dist) out.put("dist", "" + d);
        dist = d;
      }
      if (done) {
        out.event(
          "regen",
          "Регенерацію DPF завершено",
          (soot != null ? "Сажа тепер " + soot[0] + "%. " : "") +
            (first ? "Вона пройшла, коли телефон не був на зв'язку." : "Можна глушити."),
          false
        );
        reg = 0;
      } else if (want) {
        int e = 0;
        int[] x = burns ? null : ask("0178");
        if (x != null) for (int i = 0; i < 4; i++) if (((x[0] >> i) & 1) == 1 && x.length > i * 2 + 2) e =
          Math.max(e, w(x, i * 2 + 1) / 10 - 40);
        if ((burns || e > 480) && reg < 2) {
          reg = 2;
          out.event("regen", "Йде регенерація DPF", "Не глуши двигун, їдь рівно ще 10–20 хвилин.", true);
        } else if (reg == 0) {
          reg = 1;
          out.event(
            "regen",
            "DPF: потрібна регенерація",
            "Вона почалась або скоро почнеться. По змозі не глуши двигун і їдь рівно.",
            true
          );
        }
      } else if (reg > 0 && st != null) {
        reg = 0;
        out.event(
          "regen",
          "Регенерація DPF зупинилась",
          "Запит зник, але лічильник пробігу не обнулився. Блок може повторити її пізніше.",
          false
        );
      }
      first = false;
      if (reg == 2) t.insert(0, "Йде регенерація. ");
      else if (reg == 1) t.insert(0, "Потрібна регенерація. ");

      // решта загроз
      if (c != null) {
        int q = c[0] - 40;
        if (q > 108 && !hot) {
          hot = true;
          out.event("hot", "Перегрів двигуна: " + q + " °C", "Зупинись безпечно й заглуши двигун.", true);
        } else if (q < 103) hot = false;
      }
      if (o != null) {
        int q = o[0] - 40;
        if (q > 130 && !oil) {
          oil = true;
          out.event(
            "oil",
            "Олива перегріта: " + q + " °C",
            "Зменш навантаження й дай двигуну охолонути на ходу.",
            true
          );
        } else if (q < 122) oil = false;
      }
      if (v != null && v.length > 1) {
        double q = w(v, 0) / 1000.0;
        lowV = q < 12.2 ? lowV + 1 : 0;
        if (lowV >= 5 && !weak) {
          weak = true;
          out.event(
            "volt",
            "Генератор не заряджає",
            String.format(new Locale("uk"), "Напруга %.1f В на заведеному двигуні.", q),
            true
          );
        } else if (q > 13) weak = false;
      }
      if (soot != null) {
        if (soot[0] >= 110 && !full) {
          full = true;
          out.event(
            "soot",
            "DPF переповнений: " + soot[0] + "%",
            "Потрібна діагностика, не відкладай.",
            true
          );
        } else if (soot[0] < 90) full = false;
      }
      diagnosis.check(this::alive, rpm, sp == null || sp.length == 0 ? 0 : sp[0], c, wall);
      if (dtcAt == 0 || now - dtcAt > 300000) {
        dtcAt = now;
        faults();
      }
      out.live((t.length() > 0 ? t.toString() : "На зв'язку") + ". Запис іде");
      nap(step);
    }
    return STOPPED;
  }

  void cut() {
    out.event(
      "regen",
      "Регенерацію DPF перервано",
      "Двигун заглушено до її завершення. Наступного разу проїдь довше, бажано трасою.",
      true
    );
  }
}
