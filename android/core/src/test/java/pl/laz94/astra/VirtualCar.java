package pl.laz94.astra;

import java.io.*;
import java.util.*;
import java.util.concurrent.LinkedBlockingQueue;

/** Адаптер ELM327 з Astra на іншому кінці: відповідає кадрами шини на справжні команди. */
final class VirtualCar {

  volatile double rpm = 2000;
  volatile int speed = 100,
    soot = 90,
    sinceBurn = 210,
    coolant = 90,
    millivolts = 14200;
  /** Витрата з блока, л/год. -1: блок її не дає */
  volatile double fuelRate = -1;
  volatile boolean hasAirMeter, burning, unplugged, asleep;
  volatile boolean hasStage;
  volatile String stored = "4300",
    waiting = "4700";
  final Set<String> commands = Collections.synchronizedSet(new TreeSet<>());

  private final LinkedBlockingQueue<Integer> wire = new LinkedBlockingQueue<>();

  final InputStream in = new InputStream() {
    @Override
    public int available() throws IOException {
      if (unplugged) throw new IOException("Зв'язок втрачено");
      return wire.size();
    }

    @Override
    public int read() {
      return wire.poll();
    }
  };

  final OutputStream out = new OutputStream() {
    private final StringBuilder line = new StringBuilder();

    @Override
    public void write(int c) {
      if (c != '\r') {
        line.append((char) c);
        return;
      }
      String command = line.toString();
      line.setLength(0);
      if (command.equals("ATMA")) return; // прослуховування триває, доки не прийде порожній рядок
      for (char x : (answer(command) + "\r\r>").toCharArray()) wire.add((int) x);
    }
  };

  private String answer(String command) {
    if (command.isEmpty()) return asleep ? "" : "7E8 03\r1A2B3C\r";
    commands.add(command);
    if (command.startsWith("AT")) return "OK";
    if (asleep) return "NO DATA";
    String hex = data(command);
    return hex == null ? "NO DATA" : String.format("7E8%02X", hex.length() / 2) + hex;
  }

  /** Додаткові відповіді: код → повний кадр */
  final java.util.Map<String, String> extra = new java.util.concurrent.ConcurrentHashMap<>();

  private String data(String command) {
    if (extra.containsKey(command)) return extra.get(command);
    switch (command) {
      case "010C":
        return String.format("410C%04X", (int) (rpm * 4));
      case "010D":
        return String.format("410D%02X", speed);
      case "0105":
        return String.format("4105%02X", coolant + 40);
      case "015E":
        return fuelRate < 0 ? null : String.format("415E%04X", (int) (fuelRate * 20));
      case "0110":
        return hasAirMeter ? "41100FA0" : null; // 40 г/с
      case "0124":
        return hasAirMeter ? "4124C0000000" : null; // лямбда 1,5
      case "010F":
        return "410F30";
      case "0142":
        return String.format("4142%04X", millivolts);
      case "015C":
        return "415C90";
      case "0178":
        if (hasStage) return null; // як Astra J 1.6: температур вихлопу не віддає
        return burning ? "417801170C" : "4178010C80"; // 550 °C або 280 °C перед фільтром
      case "0101":
        return stored.equals("4300") ? "410100000000" : "410181000000";
      case "03":
        return stored;
      case "07":
        return waiting;
      case "22336A":
        return String.format("62336A%02X", soot);
      case "223039":
        return String.format("623039%04X", sinceBurn);
      case "2220FA":
        return burning ? "6220FA01" : "6220FA00";
      case "2220F2":
        return hasStage ? (burning ? "6220F202" : "6220F200") : null;
      default:
        return null;
    }
  }
}
