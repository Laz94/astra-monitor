package pl.laz94.astra;

import static org.junit.Assert.*;

import java.util.*;
import org.junit.Test;

public class RemindersTest {

  private static final String LIST =
    "[{\"k\":\"air\",\"x\":\"Повітряний фільтр\",\"at\":0},{\"k\":\"oc\",\"x\":\"Страховка\",\"at\":2000}]";

  @Test
  public void showsEachReminderOnceAndOnTime() {
    Set<String> sent = new HashSet<>();
    assertEquals(List.of("Повітряний фільтр"), Reminders.due(LIST, sent, 1000));
    assertEquals(List.of(), Reminders.due(LIST, sent, 1500));
    assertEquals(List.of("Страховка"), Reminders.due(LIST, sent, 2500));
  }

  @Test
  public void survivesBrokenList() {
    assertEquals(List.of(), Reminders.due("не json", new HashSet<>(), 1000));
  }
}
