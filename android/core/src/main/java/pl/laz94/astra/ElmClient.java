package pl.laz94.astra;

import java.io.*;
import java.util.*;

/** Розмова з адаптером ELM327: команда, відповідь до знака «>», розбір кадрів ISO-TP. */
class ElmClient {

  final InputStream in;
  final OutputStream os;

  ElmClient(InputStream in, OutputStream os) {
    this.in = in;
    this.os = os;
  }

  static void nap(long ms) {
    try {
      Thread.sleep(ms);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }

  void send(String s) throws IOException {
    os.write((s + "\r").getBytes("US-ASCII"));
    os.flush();
  }

  /** Читає до знака запрошення '>'. null, якщо адаптер мовчить. */
  String until(long ms) throws IOException {
    StringBuilder b = new StringBuilder();
    long end = System.nanoTime() + ms * 1000000L;
    while (System.nanoTime() < end) {
      if (Thread.currentThread().isInterrupted()) throw new IOException("stop");
      int n = in.available();
      if (n <= 0) {
        nap(8);
        continue;
      }
      int c = in.read();
      if (c < 0) throw new IOException("closed");
      if (c == '>') return b.toString().toUpperCase(Locale.ROOT);
      if (c != 0) b.append((char) c);
    }
    return null;
  }

  String cmd(String c, long ms) throws IOException {
    while (in.available() > 0) in.read();
    send(c);
    return until(ms);
  }

  static List<int[]> parse(String t) {
    List<int[]> r = new ArrayList<>();
    int[] big = null;
    int at = 0;
    if (t == null) return r;
    for (String l : t.split("[\r\n]+")) {
      l = l.replace(" ", "");
      if (!l.matches("7E8([0-9A-F]{2})+")) continue;
      int n = (l.length() - 3) / 2;
      int[] b = new int[n];
      for (int i = 0; i < n; i++) b[i] = Integer.parseInt(l.substring(3 + i * 2, 5 + i * 2), 16);
      int k = b[0] >> 4;
      if (k == 0) {
        int len = Math.min(b[0] & 15, n - 1);
        r.add(Arrays.copyOfRange(b, 1, 1 + len));
      } else if (k == 1 && n > 2) {
        big = new int[(b[0] & 15) * 256 + b[1]];
        at = 0;
        for (int i = 2; i < n && at < big.length; i++) big[at++] = b[i];
      } else if (k == 2 && big != null) {
        for (int i = 1; i < n && at < big.length; i++) big[at++] = b[i];
        if (at >= big.length) {
          r.add(big);
          big = null;
        }
      }
    }
    return r;
  }

  int[] ask(String c) throws IOException {
    String t = cmd(c, 2500);
    if (t == null) throw new IOException("Адаптер не відповів");
    int m = Integer.parseInt(c.substring(0, 2), 16) + 64,
      k = m == 0x62 ? 3 : 2;
    for (int[] b : parse(t)) {
      if (b.length <= k || b[0] != m) continue;
      boolean ok = true;
      for (int i = 1; i < k; i++) if (b[i] != Integer.parseInt(c.substring(i * 2, i * 2 + 2), 16)) ok = false;
      if (ok) return Arrays.copyOfRange(b, k, b.length);
    }
    return null;
  }

  /** Двобайтне число */
  static int w(int[] b, int i) {
    return b[i] * 256 + b[i + 1];
  }

  /** Код помилки, наприклад P0401 */
  static String code(int a, int b) {
    return (
      "" +
      "PCBU".charAt(a >> 6) +
      ((a >> 4) & 3) +
      Integer.toHexString(a & 15).toUpperCase(Locale.ROOT) +
      String.format("%02X", b)
    );
  }
}
