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
  }
  public static final int ASLEEP = 0, ENGINE_OFF = 1, STOPPED = 2, SILENT = 3;
  final InputStream in; final OutputStream os; final Out out;
  public long pause = 5000, offAfter = 60000;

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

  void faults() throws IOException {
    int[] s = ask("0101"); if (s == null) return;
    int n = s[0] & 127; String set = "";
    if (n > 0) { TreeSet<String> all = new TreeSet<>();
      for (int[] b : parse(cmd("03", 4000))) if (b.length > 2 && b[0] == 0x43) for (int i = 2; i + 1 < b.length && i < 2 + b[1] * 2; i += 2) if (b[i] != 0 || b[i + 1] != 0) all.add(code(b[i], b[i + 1]));
      set = String.join(", ", all); if (set.isEmpty()) set = "кодів: " + n; }
    String old = out.get("dtc");
    if (!set.equals(old == null ? "" : old)) {
      out.put("dtc", set);
      if (!set.isEmpty()) out.event("dtc", "Помилка двигуна: " + set, ((s[0] & 128) != 0 ? "Горить Check Engine. " : "") + "Відкрий «Помилки» в Astra Монітор, там є пояснення.", true);
    }
  }

  public int run() throws IOException {
    if (cmd("ATZ", 4000) == null) return SILENT;
    for (String c : new String[]{"ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATAR", "ATAT1", "ATSP6", "ATSH7E0"}) if (cmd(c, 2000) == null) return SILENT;
    if (!busAlive()) return ASLEEP;
    int reg = 0, miss = 0, lowV = 0, dist = -1; boolean hot = false, full = false, weak = false, ran = false; long zero = 0, dtcAt = 0;
    while (!out.stop()) {
      int[] b = ask("010C");
      if (b == null) { if (++miss >= 3) { if (reg > 0 && ran) cut(); return ASLEEP; } nap(1000); continue; }
      miss = 0; double rpm = w(b, 0) / 4.0; long now = System.nanoTime() / 1000000L;
      if (rpm < 300) {
        if (zero == 0) { zero = now; if (reg > 0 && ran) { cut(); reg = 0; } }
        if (now - zero > offAfter) return ENGINE_OFF;
        out.live("Запалювання ввімкнене, двигун не працює"); nap(Math.min(pause, 3000)); continue;
      }
      zero = 0; ran = true;
      StringBuilder t = new StringBuilder();
      int[] soot = ask("22336A"), km = ask("223039"), st = ask("2220FA"), c = ask("0105"), v = ask("0142");
      if (soot != null) t.append("Сажа ").append(soot[0]).append("%");
      if (c != null) t.append(t.length() > 0 ? ", " : "").append(c[0] - 40).append(" °C");
      if (v != null && v.length > 1) t.append(t.length() > 0 ? ", " : "").append(String.format(new Locale("uk"), "%.1f В", w(v, 0) / 1000.0));

      // регенерація
      boolean want = st != null && (st[0] & 1) == 1, done = false;
      if (km != null && km.length > 1) { int d = w(km, 0); if (dist > 20 && d < dist - 20) done = true; dist = d; }
      if (done) { out.event("regen", "Регенерацію DPF завершено", soot != null ? "Сажа тепер " + soot[0] + "%. Можна глушити." : "Можна глушити.", false); reg = 0; }
      else if (want) {
        int e = 0; int[] x = ask("0178");
        if (x != null) for (int i = 0; i < 4; i++) if ((x[0] >> i & 1) == 1 && x.length > i * 2 + 2) e = Math.max(e, w(x, i * 2 + 1) / 10 - 40);
        if (e > 480 && reg < 2) { reg = 2; out.event("regen", "Йде регенерація DPF", "Не глуши двигун, їдь рівно ще 10–20 хвилин.", true); }
        else if (reg == 0) { reg = 1; out.event("regen", "DPF: потрібна регенерація", "Вона почалась або скоро почнеться. По змозі не глуши двигун і їдь рівно.", true); }
      } else if (reg > 0 && st != null) { reg = 0; out.event("regen", "Регенерація DPF зупинилась", "Запит зник, але лічильник пробігу не обнулився. Блок може повторити її пізніше.", false); }
      if (reg == 2) t.insert(0, "Йде регенерація. "); else if (reg == 1) t.insert(0, "Потрібна регенерація. ");

      // решта загроз
      if (c != null) { int q = c[0] - 40; if (q > 108 && !hot) { hot = true; out.event("hot", "Перегрів двигуна: " + q + " °C", "Зупинись безпечно й заглуши двигун.", true); } else if (q < 103) hot = false; }
      if (v != null && v.length > 1) { double q = w(v, 0) / 1000.0; lowV = q < 12.2 ? lowV + 1 : 0; if (lowV >= 5 && !weak) { weak = true; out.event("volt", "Генератор не заряджає", String.format(new Locale("uk"), "Напруга %.1f В на заведеному двигуні.", q), true); } else if (q > 13) weak = false; }
      if (soot != null) { if (soot[0] >= 110 && !full) { full = true; out.event("soot", "DPF переповнений: " + soot[0] + "%", "Потрібна діагностика, не відкладай.", true); } else if (soot[0] < 90) full = false; }
      if (dtcAt == 0 || now - dtcAt > 300000) { dtcAt = now; faults(); }
      out.live(t.length() > 0 ? t.toString() : "На зв'язку");
      nap(pause);
    }
    return STOPPED;
  }
  void cut() { out.event("regen", "Регенерацію DPF перервано", "Двигун заглушено до її завершення. Наступного разу проїдь довше, бажано трасою.", true); }
}
