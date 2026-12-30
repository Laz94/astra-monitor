package pl.laz94.astra;
/** Жива перевірка обміну у збірці: публікує пробний запис у тестову тему. */
public class MqttTest { public static void main(String[] a) throws Exception { String k = "00112233445566778899aabbccddeeff"; byte[] p = Mqtt.seal(k, a[0]); for (String h : Mqtt.HUB) try { Mqtt.publish(h, Mqtt.topic(k) + "bg", p); System.out.println("MQTT OK " + h); } catch (Exception e) { System.out.println("MQTT FAIL " + h + " " + e); } } }
