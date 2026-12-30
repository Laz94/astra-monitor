package pl.laz94.astra;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.spec.*;
import org.junit.Test;

public class MqttTest {

  private static final String KEY = "00112233445566778899aabbccddeeff";

  /** Те саме значення перевіряє web/test/sync.test.ts: інакше телефони не знайдуть один одного. */
  @Test
  public void topicMatchesWebApp() throws Exception {
    assertEquals("astra/7ff6de64dab8c84cf9c1e05456672ce0/", Mqtt.topic(KEY));
  }

  @Test
  public void webAppCanDecrypt() throws Exception {
    byte[] sealed = Mqtt.seal(KEY, "{\"сажа\":64}");
    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(
      Cipher.DECRYPT_MODE,
      new SecretKeySpec(Mqtt.sha("k" + KEY), "AES"),
      new GCMParameterSpec(128, sealed, 0, 12)
    );
    byte[] text = c.doFinal(sealed, 12, sealed.length - 12);
    assertEquals("{\"сажа\":64}", new String(text, StandardCharsets.UTF_8));
    assertFalse(Arrays.equals(sealed, Mqtt.seal(KEY, "{\"сажа\":64}")));
  }

  /** Живі публічні сервери. Запускається лише в CI, щоб тести працювали й без інтернету. */
  @Test(timeout = 60000)
  public void publicBrokersAcceptMessages() throws Exception {
    assumeTrue(System.getenv("LIVE_BROKERS") != null);
    int accepted = 0;
    for (String host : Mqtt.HUB) {
      try {
        Mqtt.publish(host, Mqtt.topic(KEY) + "ci", Mqtt.seal(KEY, "{\"v\":1}"));
        accepted++;
      } catch (java.io.IOException e) {
        System.out.println(host + ": " + e.getMessage());
      }
    }
    assertTrue("потрібен хоча б один робочий сервер", accepted > 0);
  }
}
