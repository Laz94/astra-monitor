package pl.laz94.astra;

import android.Manifest;
import android.bluetooth.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;
import java.io.IOException;
import java.util.*;

/** Класичний Bluetooth (SPP) до спареного адаптера. */
@SuppressWarnings("MissingPermission")
final class Link {

  static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805f9b34fb");

  static SharedPreferences prefs(Context c) {
    return c.getSharedPreferences("astra", Context.MODE_PRIVATE);
  }

  static boolean allowed(Context c) {
    return (
      Build.VERSION.SDK_INT < 31 ||
      c.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
    );
  }

  static BluetoothAdapter bt(Context c) {
    BluetoothManager m = c.getSystemService(BluetoothManager.class);
    return m == null ? null : m.getAdapter();
  }

  static boolean looksObd(String n) {
    return n != null && n.toUpperCase(Locale.ROOT).matches(".*(V-?LINK|OBD|ELM|VGATE|ICAR|VIECAR|VEEPEAK).*");
  }

  /** Назва адаптера. Дозвіл можуть забрати просто під час роботи, тож без нього лишається звична. */
  static String name(BluetoothDevice d) {
    try {
      String n = d.getName();
      return n == null ? "V-LINK" : n;
    } catch (SecurityException e) {
      return "V-LINK";
    }
  }

  static BluetoothDevice find(Context c) {
    if (!allowed(c)) return null;
    BluetoothAdapter a = bt(c);
    if (a == null || !a.isEnabled()) return null;
    String want = prefs(c).getString("mac", "");
    BluetoothDevice guess = null;
    for (BluetoothDevice d : a.getBondedDevices()) {
      if (d.getAddress().equals(want)) return d;
      if (guess == null && looksObd(d.getName())) guess = d;
    }
    return guess;
  }

  static BluetoothSocket open(BluetoothDevice d) throws IOException {
    BluetoothSocket s = d.createInsecureRfcommSocketToServiceRecord(SPP);
    try {
      s.connect();
      return s;
    } catch (IOException first) {
      try {
        s.close();
      } catch (IOException ignored) {}
      BluetoothSocket z = d.createRfcommSocketToServiceRecord(SPP);
      try {
        z.connect();
        return z;
      } catch (IOException e) {
        try {
          z.close();
        } catch (IOException ignored) {}
        throw e;
      }
    }
  }
}
