package pl.laz94.astra;

import java.io.*;
import java.util.*;

/** Фонове спостереження. Без Android-класів, щоб логіку можна було перевіряти окремо. Лише команди читання. */
public class Core {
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
    void trip(long t, long end, double sec, double km, int max);
    void faults(long t, List<String> stored, List<String> waiting);
  }
  public static final int ASLEEP = 0, ENGINE_OFF = 1, STOPPED = 2, SILENT = 3;
  final InputStream in; final OutputStream os; final Out out;
  public long pause = 5000, offAfter = 60000, step = 350, rowEvery = 60000, snapEvery = 600000;

  public Core(InputStream i, OutputStream o, Out c) { in = i; os = o; out = c; }

  static void nap(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }

  void send(String s) throws IOException { os.write((s + "\r").getBytes("US-ASCII")); os.flush(); }

  /** Читає до знака запрошення '>'. null, якщо адаптер мовчить. */
  String until(long ms) throws IOException {
    StringBuilder b = new StringBuilder(); long end = System.nanoTime() + ms * 1000000L;
    while (System.nanoTime() < end) {
      if (Thread.currentThread().isInterrupted()) throw new IOException("stop");
      int n = in.available();
      if (n <= 0) { nap(8); continue; }
      int c = in.read(); if (c < 0) throw new IOException("closed");
      if (c == '>') return b.toString().toUpperCase(Locale.ROOT);
      if (c != 0) b.append((char) c);
    }
    return null;
  }
  String cmd(String c, long ms) throws IOException { while (in.available() > 0) in.read(); send(c); return until(ms); }

  static List<int[]> parse(String t) {
    List<int[]> r = new ArrayList<>(); int[] big = null; int at = 0;
    if (t == null) return r;
    for (String l : t.split("[\r\n]+")) {
      l = l.replace(" ", "");
      if (!l.matches("7E8([0-9A-F]{2})+")) continue;
      int n = (l.length() - 3) / 2; int[] b = new int[n];
      for (int i = 0; i < n; i++) b[i] = Integer.parseInt(l.substring(3 + i * 2, 5 + i * 2), 16);
      int k = b[0] >> 4;
      if (k == 0) { int len = Math.min(b[0] & 15, n - 1); r.add(Arrays.copyOfRange(b, 1, 1 + len)); }
      else if (k == 1 && n > 2) { big = new int[(b[0] & 15) * 256 + b[1]]; at = 0; for (int i = 2; i < n && at < big.length; i++) big[at++] = b[i]; }
      else if (k == 2 && big != null) { for (int i = 1; i < n && at < big.length; i++) big[at++] = b[i]; if (at >= big.length) { r.add(big); big = null; } }
    }
    return r;
  }
  int[] ask(String c) throws IOException {
    String t = cmd(c, 2500); if (t == null) throw new IOException("Адаптер не відповів");
    int m = Integer.parseInt(c.substring(0, 2), 16) + 64, k = m == 0x62 ? 3 : 2;
    for (int[] b : parse(t)) {
      if (b.length <= k || b[0] != m) continue;
      boolean ok = true; for (int i = 1; i < k; i++) if (b[i] != Integer.parseInt(c.substring(i * 2, i * 2 + 2), 16)) ok = false;
      if (ok) return Arrays.copyOfRange(b, k, b.length);
    }
    return null;
  }
  // ---- запис
  final Map<String, String> raw = new TreeMap<>(); final Map<String, Integer> dead = new HashMap<>(); int at = 0;
  long tT = 0, tEnd = 0, vAt = 0, rowAt = 0, snapAt = 0; double tS = 0, tKm = 0, vPrev = 0; int tMax = 0, lastSoot = -1; boolean fresh = false;
  /** Питає блок і запам'ятовує сиру відповідь для журналу. */
  int[] read(String c) throws IOException {
    int[] b = ask(c); if (b == null || b.length == 0) { dead.merge(c, 1, Integer::sum); return null; }
    dead.remove(c); StringBuilder h = new StringBuilder(); for (int x : b) h.append(String.format("%02X", x)); raw.put(c, h.toString()); return b;
  }
  /** Кілька наступних датчиків зі списку: за хвилину проходить усі. Коди, на які блок мовчить, пропускає. */
  void sweep(List<String> plan, int n) throws IOException {
    for (int tries = 0; n > 0 && tries < plan.size() && !out.stop(); tries++) {
      String c = plan.get(at++ % plan.size());
      if (!c.matches("(01|1A)[0-9A-F]{2}|22[0-9A-F]{4}") || dead.getOrDefault(c, 0) >= 3) continue; // лише команди читання
      read(c); n--;
    }
  }
  void loadTrip(long wall) {
    tT = wall; tEnd = wall; tS = tKm = 0; tMax = 0; vAt = 0;
    String o = out.get("trip"); if (o == null) return;
    try { String[] x = o.split(";"); long e = Long.parseLong(x[1]); if (wall - e < 300000 && wall >= e) { tT = Long.parseLong(x[0]); tS = Double.parseDouble(x[2]); tKm = Double.parseDouble(x[3]); tMax = Integer.parseInt(x[4]); } } catch (RuntimeException ignored) {}
  }
  void saveTrip() {
    if (tT == 0) return; out.put("trip", tT + ";" + tEnd + ";" + tS + ";" + tKm + ";" + tMax);
    if (tKm > .2) out.trip(tT, tEnd, tS, tKm, tMax);
  }
  void flush(long wall) { if (!raw.isEmpty()) out.row(wall, raw); saveTrip(); }
  void endTrip() {
    if (tT == 0) return; flush(tEnd); if (lastSoot >= 0) out.snap(tEnd, lastSoot);
    if (tKm > .5 && !out.stop()) { String d = out.get("dtc"); out.event("trip", String.format(new Locale("uk"), "Поїздку записано: %.1f км", tKm), Math.round(tS / 60) + " хв" + (lastSoot >= 0 ? ", сажа " + lastSoot + "%" : "") + (d == null ? "" : d.isEmpty() ? ", помилок немає" : ", помилки: " + d), false); }
    tT = 0; raw.clear();
  }
  void burned(int km, int now, boolean seen) {
    out.burn(System.currentTimeMillis(), km); if (!seen) return;
    String o = out.get("burns"); List<String> l = new ArrayList<>(); if (o != null && !o.isEmpty()) l.addAll(Arrays.asList(o.split(","))); l.add("" + km); while (l.size() > 3) l.remove(0); out.put("burns", String.join(",", l));
    int sum = 0; for (String x : l) sum += Integer.parseInt(x);
    if (l.size() == 3 && sum / 3 < 200) out.event("often", "DPF: регенерації зачасті", "Останні три через " + String.join(", ", l) + " км. Варто перевірити датчик тиску DPF, EGR і форсунки та рівень оливи.", false);
  }
  static int w(int[] b, int i) { return b[i] * 256 + b[i + 1]; }

  /** Слухає шину, нічого в неї не надсилаючи: так авто, що стоїть, не будиться. */
  boolean busAlive() throws IOException {
    while (in.available() > 0) in.read();
    send("ATMA"); nap(500); send("");
    String t = until(2500); while (in.available() > 0) in.read(); nap(60); while (in.available() > 0) in.read();
    if (t == null) return false;
    if (t.contains("BUFFER")) return true;
    for (String l : t.split("[\r\n]+")) if (l.replace(" ", "").matches("[0-9A-F]{5,}")) return true;
    return false;
  }

  static String code(int a, int b) { return "" + "PCBU".charAt(a >> 6) + ((a >> 4) & 3) + Integer.toHexString(a & 15).toUpperCase(Locale.ROOT) + String.format("%02X", b); }

  TreeSet<String> codes(String m) throws IOException {
    TreeSet<String> all = new TreeSet<>(); int k = Integer.parseInt(m, 16) + 64;
    for (int[] b : parse(cmd(m, 4000))) if (b.length > 2 && b[0] == k) for (int i = 2; i + 1 < b.length && i < 2 + b[1] * 2; i += 2) if (b[i] != 0 || b[i + 1] != 0) all.add(code(b[i], b[i + 1]));
    return all;
  }
  void faults() throws IOException {
    int[] s = ask("0101"); if (s == null || s.length == 0) return;
    int n = s[0] & 127; TreeSet<String> now = n > 0 ? codes("03") : new TreeSet<>(), wait = codes("07"); wait.removeAll(now);
    String set = String.join(", ", now); if (n > 0 && set.isEmpty()) set = "кодів: " + n;
    if (n == 0 || !now.isEmpty()) out.faults(System.currentTimeMillis(), new ArrayList<>(now), new ArrayList<>(wait));
    String old = out.get("dtc"), soon = String.join(", ", wait), was = out.get("dtc7");
    if (old == null || !set.equals(old)) {
      out.put("dtc", set);
      if (!set.isEmpty()) out.event("dtc", "Помилка двигуна: " + set, ((s[0] & 128) != 0 ? "Горить Check Engine. " : "") + "Відкрий «Помилки» в Astra Монітор, там є пояснення.", true);
    }
    if (!soon.equals(was == null ? "" : was)) {
      out.put("dtc7", soon);
      if (!soon.isEmpty()) out.event("dtc7", "Можлива помилка: " + soon, "Блок її помітив, але ще не підтвердив. Якщо повториться, збережеться як помилка.", false);
    }
  }

  public int run() throws IOException { try { return watch(); } finally { endTrip(); } }
  int watch() throws IOException {
    if (cmd("ATZ", 4000) == null) return SILENT;
    for (String c : new String[]{"ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATAR", "ATAT1", "ATSP6", "ATSH7E0"}) if (cmd(c, 2000) == null) return SILENT;
    if (!busAlive()) return ASLEEP;
    int reg = 0, miss = 0, lowV = 0, dist = -1, rest = 0; boolean first = true, oil = false, flat = false, hot = false, full = false, weak = false, ran = false; long zero = 0, dtcAt = 0, chkAt = 0; List<String> plan = out.plan();
    try { dist = Integer.parseInt(out.get("dist")); } catch (RuntimeException ignored) {}
    while (!out.stop()) {
      int[] b = read("010C");
      if (b == null) { if (++miss >= 3) { if (reg > 0 && ran) cut(); return ASLEEP; } nap(1000); continue; }
      miss = 0; double rpm = w(b, 0) / 4.0; long now = System.nanoTime() / 1000000L;
      if (rpm < 300) {
        if (zero == 0) { zero = now; if (reg > 0 && ran) { cut(); reg = 0; } }
        if (now - zero > offAfter) return ENGINE_OFF;
        vAt = 0; int[] q = ask("0142"); rest = q != null && q.length > 1 && w(q, 0) < 11800 ? rest + 1 : 0;
        if (rest >= 5 && !flat) { flat = true; out.event("volt", "Акумулятор слабкий", String.format(new Locale("uk"), "%.1f В із заглушеним двигуном.", w(q, 0) / 1000.0), true); }
        out.live("Запалювання ввімкнене, двигун не працює"); nap(Math.min(pause, 3000)); continue;
      }
      zero = 0; ran = true; long wall = System.currentTimeMillis();
      if (tT == 0) { loadTrip(wall); rowAt = now; }
      int[] sp = read("010D"); now = System.nanoTime() / 1000000L; wall = System.currentTimeMillis();
      if (sp != null) { double h = vAt == 0 ? 0 : Math.min(10000, now - vAt) / 1000.0; tS += h; tKm += (vPrev + sp[0]) / 2 * h / 3600; vPrev = sp[0]; tMax = Math.max(tMax, sp[0]); vAt = now; }
      tEnd = wall;
      if (now - rowAt >= rowEvery) { rowAt = now; flush(wall); }
      if (chkAt != 0 && now - chkAt < pause) { sweep(plan, 3); nap(step); continue; }
      chkAt = now;
      StringBuilder t = new StringBuilder();
      int[] soot = read("22336A"), km = read("223039"), st = read("2220FA"), c = read("0105"), v = read("0142"), o = read("015C");
      if (soot != null) { lastSoot = soot[0]; if (snapAt == 0 || now - snapAt >= snapEvery) { snapAt = now; out.snap(wall, soot[0]); } }
      if (soot != null) t.append("Сажа ").append(soot[0]).append("%");
      if (c != null) t.append(t.length() > 0 ? ", " : "").append(c[0] - 40).append(" °C");
      if (v != null && v.length > 1) t.append(t.length() > 0 ? ", " : "").append(String.format(new Locale("uk"), "%.1f В", w(v, 0) / 1000.0));

      // регенерація
      boolean want = st != null && (st[0] & 1) == 1, done = false;
      if (km != null && km.length > 1) { int d = w(km, 0); if (dist > 30 && d < dist - 25) { done = true; burned(dist, d, !first); } if (d != dist) out.put("dist", "" + d); dist = d; }
      if (done) { out.event("regen", "Регенерацію DPF завершено", (soot != null ? "Сажа тепер " + soot[0] + "%. " : "") + (first ? "Вона пройшла, коли телефон не був на зв'язку." : "Можна глушити."), false); reg = 0; }
      else if (want) {
        int e = 0; int[] x = ask("0178");
        if (x != null) for (int i = 0; i < 4; i++) if ((x[0] >> i & 1) == 1 && x.length > i * 2 + 2) e = Math.max(e, w(x, i * 2 + 1) / 10 - 40);
        if (e > 480 && reg < 2) { reg = 2; out.event("regen", "Йде регенерація DPF", "Не глуши двигун, їдь рівно ще 10–20 хвилин.", true); }
        else if (reg == 0) { reg = 1; out.event("regen", "DPF: потрібна регенерація", "Вона почалась або скоро почнеться. По змозі не глуши двигун і їдь рівно.", true); }
      } else if (reg > 0 && st != null) { reg = 0; out.event("regen", "Регенерація DPF зупинилась", "Запит зник, але лічильник пробігу не обнулився. Блок може повторити її пізніше.", false); }
      first = false;
      if (reg == 2) t.insert(0, "Йде регенерація. "); else if (reg == 1) t.insert(0, "Потрібна регенерація. ");

      // решта загроз
      if (c != null) { int q = c[0] - 40; if (q > 108 && !hot) { hot = true; out.event("hot", "Перегрів двигуна: " + q + " °C", "Зупинись безпечно й заглуши двигун.", true); } else if (q < 103) hot = false; }
      if (o != null) { int q = o[0] - 40; if (q > 130 && !oil) { oil = true; out.event("oil", "Олива перегріта: " + q + " °C", "Зменш навантаження й дай двигуну охолонути на ходу.", true); } else if (q < 122) oil = false; }
      if (v != null && v.length > 1) { double q = w(v, 0) / 1000.0; lowV = q < 12.2 ? lowV + 1 : 0; if (lowV >= 5 && !weak) { weak = true; out.event("volt", "Генератор не заряджає", String.format(new Locale("uk"), "Напруга %.1f В на заведеному двигуні.", q), true); } else if (q > 13) weak = false; }
      if (soot != null) { if (soot[0] >= 110 && !full) { full = true; out.event("soot", "DPF переповнений: " + soot[0] + "%", "Потрібна діагностика, не відкладай.", true); } else if (soot[0] < 90) full = false; }
      if (dtcAt == 0 || now - dtcAt > 300000) { dtcAt = now; faults(); }
      out.live((t.length() > 0 ? t.toString() : "На зв'язку") + ". Запис іде");
      nap(step);
    }
    return STOPPED;
  }
  void cut() { out.event("regen", "Регенерацію DPF перервано", "Двигун заглушено до її завершення. Наступного разу проїдь довше, бажано трасою.", true); }
}
