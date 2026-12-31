package pl.laz94.astra;

import java.util.*;

/** Пам'ять і сповіщення телефона для тестів спостерігача. */
final class Phone implements EngineMonitor.Out {

  static final class Trip {

    final long start;
    final double seconds, km, liters;
    final int max;

    Trip(long start, double seconds, double km, int max, double liters) {
      this.start = start;
      this.seconds = seconds;
      this.km = km;
      this.max = max;
      this.liters = liters;
    }
  }

  final Map<String, String> memory = new HashMap<>();
  final List<String> events = Collections.synchronizedList(new ArrayList<>());
  final List<Integer> burns = new ArrayList<>(),
    soot = new ArrayList<>();
  final Map<Long, Trip> trips = new LinkedHashMap<>();
  final List<Map<String, String>> rows = new ArrayList<>();
  final List<List<String>> faults = new ArrayList<>();
  List<String> plan = List.of();
  volatile boolean stopped;

  boolean notified(String text) {
    return events.stream().anyMatch(e -> e.contains(text));
  }

  @Override
  public void event(String key, String title, String text, boolean urgent) {
    events.add(title);
  }

  @Override
  public void live(String text) {}

  @Override
  public String get(String k) {
    return memory.get(k);
  }

  @Override
  public void put(String k, String v) {
    memory.put(k, v);
  }

  @Override
  public boolean stop() {
    return stopped;
  }

  @Override
  public List<String> plan() {
    return plan;
  }

  @Override
  public void row(long t, Map<String, String> raw) {
    rows.add(new TreeMap<>(raw));
  }

  @Override
  public void snap(long t, int value) {
    soot.add(value);
  }

  @Override
  public void burn(long t, int km) {
    burns.add(km);
  }

  @Override
  public void trip(long t, long end, double sec, double km, int max, double liters) {
    trips.put(t, new Trip(t, sec, km, max, liters));
  }

  @Override
  public void faults(long t, List<String> stored, List<String> waiting) {
    faults.add(stored);
    faults.add(waiting);
  }
}
