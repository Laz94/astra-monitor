package pl.laz94.astra;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import javax.crypto.Cipher;
import javax.crypto.spec.*;
import javax.net.ssl.*;

/** Одна зашифрована публікація в MQTT 3.1.1 (retain, QoS 1). Без Android-класів, щоб перевіряти окремо. */
final class Mqtt {

  static final String[] HUB = { "broker.emqx.io", "broker.hivemq.com" };

  static byte[] sha(String s) throws GeneralSecurityException {
    return MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
  }

  static String topic(String key) throws GeneralSecurityException {
    StringBuilder b = new StringBuilder("astra/");
    byte[] h = sha("t" + key);
    for (int i = 0; i < 16; i++) b.append(String.format("%02x", h[i]));
    return b + "/";
  }

  static byte[] seal(String key, String text) throws GeneralSecurityException {
    byte[] iv = new byte[12];
    new SecureRandom().nextBytes(iv);
    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(sha("k" + key), "AES"), new GCMParameterSpec(128, iv));
    byte[] e = c.doFinal(text.getBytes(StandardCharsets.UTF_8)),
      r = new byte[12 + e.length];
    System.arraycopy(iv, 0, r, 0, 12);
    System.arraycopy(e, 0, r, 12, e.length);
    return r;
  }

  private static void str(ByteArrayOutputStream o, String s) {
    byte[] b = s.getBytes(StandardCharsets.UTF_8);
    o.write(b.length >> 8);
    o.write(b.length & 255);
    o.write(b, 0, b.length);
  }

  private static void send(OutputStream o, int head, ByteArrayOutputStream body) throws IOException {
    ByteArrayOutputStream p = new ByteArrayOutputStream();
    p.write(head);
    int n = body.size();
    do {
      int d = n % 128;
      n /= 128;
      p.write(n > 0 ? d | 128 : d);
    } while (n > 0);
    body.writeTo(p);
    o.write(p.toByteArray());
    o.flush();
  }

  private static int[] read(DataInputStream i) throws IOException {
    int h = i.readUnsignedByte(),
      l = 0,
      m = 1,
      d;
    do {
      d = i.readUnsignedByte();
      l += (d & 127) * m;
      m *= 128;
    } while ((d & 128) != 0 && m < 1 << 28);
    int[] r = new int[l + 1];
    r[0] = h;
    for (int k = 1; k <= l; k++) r[k] = i.readUnsignedByte();
    return r;
  }

  static void publish(String host, String topic, byte[] data) throws IOException {
    Socket t = new Socket();
    t.connect(new InetSocketAddress(host, 8883), 12000);
    t.setSoTimeout(15000);
    try (
      SSLSocket s = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(
        t,
        host,
        8883,
        true
      )
    ) {
      SSLParameters p = s.getSSLParameters();
      p.setEndpointIdentificationAlgorithm("HTTPS");
      s.setSSLParameters(p);
      s.startHandshake();
      OutputStream o = s.getOutputStream();
      DataInputStream i = new DataInputStream(new BufferedInputStream(s.getInputStream()));
      ByteArrayOutputStream b = new ByteArrayOutputStream();
      str(b, "MQTT");
      b.write(4);
      b.write(2);
      b.write(0);
      b.write(60);
      str(b, "am" + Long.toHexString(new SecureRandom().nextLong()));
      send(o, 0x10, b);
      int[] a = read(i);
      if (a[0] >> 4 != 2 || a.length < 3 || a[2] != 0) throw new IOException("connack");
      b = new ByteArrayOutputStream();
      str(b, topic);
      b.write(0);
      b.write(1);
      b.write(data, 0, data.length);
      send(o, 0x33, b);
      a = read(i);
      if (a[0] >> 4 != 4) throw new IOException("puback");
      o.write(new byte[] { (byte) 0xE0, 0 });
      o.flush();
    }
  }
}
