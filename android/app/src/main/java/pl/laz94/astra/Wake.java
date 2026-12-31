package pl.laz94.astra;

import android.content.*;

/** Запуск після перезавантаження і коли телефон з'єднався з будь-яким Bluetooth (наприклад, магнітолою). */
public class Wake extends BroadcastReceiver {

  @Override
  public void onReceive(Context c, Intent i) {
    if (i != null && i.getAction() != null) Watch.start(
      c,
      "android.bluetooth.device.action.ACL_CONNECTED".equals(i.getAction())
    );
  }
}
