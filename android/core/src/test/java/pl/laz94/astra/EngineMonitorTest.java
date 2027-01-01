package pl.laz94.astra;

import static org.junit.Assert.*;

import java.io.IOException;
import java.util.*;
import org.junit.Test;

/** Повні поїздки з віртуальним авто: від запуску двигуна до сповіщень і записів. */
public class EngineMonitorTest {

  private final VirtualCar car = new VirtualCar();
  private final Phone phone = new Phone();

  /** Спостерігач із прискореним часом: секунди замість хвилин. */
  private EngineMonitor monitor() {
    EngineMonitor m = new EngineMonitor(car.in, car.out, phone);
    m.pause = 150;
    m.step = 10;
    m.rowEvery = 700;
    m.offAfter = 300;
    m.snapEvery = 500;
    return m;
  }

  /** Змінює авто під час їзди, поки спостерігач працює у своєму потоці. */
  private int drive(Runnable... stages) throws IOException {
    Thread road = new Thread(() -> {
      for (Runnable stage : stages) {
        ElmClient.nap(1500);
        stage.run();
      }
    });
    road.start();
    try {
      return monitor().run();
    } finally {
      road.interrupt();
    }
  }

  private void engineOff() {
    car.rpm = 0;
  }

  @Test(timeout = 20000)
  public void recordsTripAndStopsWhenEngineIsOff() throws IOException {
    car.speed = 250;
    assertEquals(EngineMonitor.ENGINE_OFF, drive(() -> {}, () -> {}, this::engineOff));
    assertEquals(1, phone.trips.size());
    Phone.Trip trip = phone.trips.values().iterator().next();
    assertEquals(250, trip.max);
    assertEquals((trip.seconds * 250) / 3600, trip.km, trip.km * 0.1);
    assertFalse(phone.rows.isEmpty());
    assertEquals("5A", phone.rows.get(0).get("22336A"));
  }

  private Phone.Trip onlyTrip() {
    assertEquals(1, phone.trips.size());
    return phone.trips.values().iterator().next();
  }

  @Test(timeout = 20000)
  public void countsFuelReportedByEngine() throws IOException {
    car.speed = 250;
    car.fuelRate = 6;
    drive(() -> {}, () -> {}, this::engineOff);
    Phone.Trip trip = onlyTrip();
    assertEquals((trip.seconds * 6) / 3600, trip.liters, trip.liters * 0.1);
  }

  @Test(timeout = 20000)
  public void estimatesFuelFromAirAndLambda() throws IOException {
    car.speed = 250;
    car.hasAirMeter = true;
    drive(() -> {}, () -> {}, this::engineOff);
    Phone.Trip trip = onlyTrip();
    double litersPerHour = (40 * 3600) / (1.5 * 14.5 * 835);
    assertEquals((trip.seconds * litersPerHour) / 3600, trip.liters, trip.liters * 0.15);
  }

  @Test(timeout = 20000)
  public void doesNotInventFuel() throws IOException {
    car.speed = 250;
    drive(() -> {}, () -> {}, this::engineOff);
    assertEquals(-1, onlyTrip().liters, 0);
  }

  @Test(timeout = 20000)
  public void shortStopContinuesSameTrip() throws IOException {
    car.speed = 250;
    drive(() -> {}, () -> {}, this::engineOff);
    car.rpm = 2000;
    drive(() -> {}, this::engineOff);
    assertEquals("коротка зупинка не має ділити поїздку", 1, phone.trips.size());
  }

  @Test(timeout = 20000)
  public void sendsOnlyReadCommands() throws IOException {
    phone.plan = List.of("010F", "04", "ATZ", "2E1234", "3101", "221234");
    drive(() -> {}, this::engineOff);
    for (String c : car.commands) assertTrue(c, c.matches("AT.*|0[137].*|09..|1A..|22.{4}"));
    assertTrue(car.commands.contains("010F"));
    assertFalse(car.commands.contains("04"));
    assertFalse(car.commands.contains("2E1234"));
  }

  @Test(timeout = 20000)
  public void searchesHiddenCodesOnlyWhileStanding() throws IOException {
    drive(() -> {}, this::engineOff);
    assertFalse("на ходу пошук не йде", car.commands.contains("222000"));
    car.rpm = 800;
    car.speed = 0;
    drive(() -> {}, this::engineOff);
    assertTrue(car.commands.contains("222000"));
    int first = Integer.parseInt(phone.memory.get("found").split(";")[0]);
    assertTrue(first > 0);
    car.rpm = 800;
    drive(() -> {}, this::engineOff);
    assertTrue("продовжує з того самого місця", Integer.parseInt(phone.memory.get("found").split(";")[0]) > first);
    assertEquals(1, Collections.frequency(car.commands, "222000"));
  }

  /** Навантаження 80 %, блок просить 200 кПа */
  private void underLoad(int realKpa) {
    car.extra.put("0104", "4104CC");
    car.extra.put("22328A", "62328A4E20");
    car.extra.put("010B", String.format("410B%02X", realKpa));
  }

  @Test(timeout = 20000)
  public void reportsTurboThatDoesNotFollowCommand() throws IOException {
    underLoad(140);
    drive(() -> {}, () -> {}, this::engineOff);
    assertTrue(phone.notified("Турбіна не дотягує"));
  }

  @Test(timeout = 20000)
  public void staysQuietWhenTurboFollows() throws IOException {
    underLoad(190);
    drive(() -> {}, () -> {}, this::engineOff);
    assertFalse(phone.notified("Турбіна"));
  }

  @Test(timeout = 20000)
  public void reportsEngineThatNeverWarmsUp() throws IOException {
    car.coolant = 60;
    EngineMonitor m = monitor();
    m.diagnosis.warmAfter = 100;
    Thread road = new Thread(() -> {
      ElmClient.nap(4500);
      engineOff();
    });
    road.start();
    m.run();
    assertTrue(phone.notified("не прогрівається"));
  }

  @Test(timeout = 20000)
  public void announcesRegenerationFromStartToEnd() throws IOException {
    drive(
      () -> car.burning = true,
      () -> {
        car.burning = false;
        car.sinceBurn = 1;
        car.soot = 20;
      },
      this::engineOff
    );
    assertTrue(phone.notified("Йде регенерація") || phone.notified("потрібна регенерація"));
    assertTrue(phone.notified("Регенерацію DPF завершено"));
    assertEquals(List.of(210), phone.burns);
  }

  @Test(timeout = 20000)
  public void seesRegenerationWithoutExhaustSensors() throws IOException {
    car.hasStage = true;
    drive(() -> car.burning = true, this::engineOff);
    assertTrue(phone.notified("Йде регенерація"));
  }

  @Test(timeout = 20000)
  public void warnsWhenRegenerationIsInterrupted() throws IOException {
    drive(() -> car.burning = true, this::engineOff);
    assertTrue(phone.notified("Регенерацію DPF перервано"));
    assertTrue(phone.burns.isEmpty());
  }

  @Test(timeout = 20000)
  public void warnsAboutOverheatingOnce() throws IOException {
    drive(() -> car.coolant = 112, () -> {}, this::engineOff);
    assertEquals(
      1,
      phone.events
        .stream()
        .filter(e -> e.startsWith("Перегрів"))
        .count()
    );
  }

  @Test(timeout = 20000)
  public void savesFaultsAndDoesNotRepeatThem() throws IOException {
    car.stored = "43010401";
    car.waiting = "47012463";
    drive(() -> {}, this::engineOff);
    car.rpm = 2000;
    drive(() -> {}, this::engineOff);
    assertEquals(List.of("P0401"), phone.faults.get(0));
    assertEquals(List.of("P2463"), phone.faults.get(1));
    assertEquals(
      1,
      phone.events
        .stream()
        .filter(e -> e.startsWith("Помилка двигуна"))
        .count()
    );
  }

  @Test(timeout = 20000)
  public void keepsTripWhenAdapterIsUnplugged() {
    car.speed = 250;
    assertThrows(IOException.class, () -> drive(() -> {}, () -> {}, () -> car.unplugged = true));
    assertEquals(1, phone.trips.size());
  }

  @Test(timeout = 20000)
  public void doesNotWakeSleepingCar() throws IOException {
    car.asleep = true;
    assertEquals(EngineMonitor.ASLEEP, monitor().run());
    assertTrue("авто, що спить, лише слухаємо", car.commands.stream().allMatch(c -> c.startsWith("AT")));
    assertTrue(phone.events.isEmpty());
  }
}
