package pl.laz94.astra;

import static org.junit.Assert.*;

import android.app.Activity;
import android.content.Intent;
import android.os.SystemClock;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.*;
import org.junit.*;
import org.junit.runner.RunWith;

/** На справжньому WebView: програма відкривається без інтернету й бере всі файли із застосунку. */
@RunWith(AndroidJUnit4.class)
public class OfflineTest {

  private Main screen;

  @Before
  public void open() {
    shell("svc wifi disable");
    shell("svc data disable");
    Intent intent = new Intent(
      InstrumentationRegistry.getInstrumentation().getTargetContext(),
      Main.class
    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    Activity activity = InstrumentationRegistry.getInstrumentation().startActivitySync(intent);
    screen = (Main) activity;
  }

  @After
  public void restoreNetwork() {
    screen.finish();
    shell("svc wifi enable");
    shell("svc data enable");
  }

  @Test
  public void pageStartsWithoutNetwork() throws Exception {
    await("document.querySelectorAll('#nav button').length", "5");
    assertEquals("\"" + BuildConfig.VERSION_NAME + "\"", js("AstraNative.version()"));
    await("document.getElementById('carImg').naturalWidth > 0", "true");
    await("document.fonts.check('16px \"Sofia Sans Variable\"', 'Їжак')", "true");
  }

  /** Чек намальований у самому тесті, розпізнавання справжнє. */
  @Test
  public void readsReceiptWithoutNetwork() throws Exception {
    await("document.querySelectorAll('#nav button').length", "5");
    js(
      "(() => {" +
        "const open = document.createElement('button'); open.dataset.g = 'scan'; document.body.append(open); open.click();" +
        "const c = document.createElement('canvas'); c.width = 900; c.height = 420; const x = c.getContext('2d');" +
        "x.fillStyle = '#eee'; x.fillRect(0, 0, 900, 420); x.fillStyle = '#333'; x.font = '44px monospace';" +
        "['ORLEN', '2026-01-08 17:42', 'DIESEL', '41,24 L x 6,97 287,44', 'SUMA PLN 287,44']" +
        ".forEach((t, i) => x.fillText(t, 50, 80 + i * 70));" +
        "c.toBlob(b => { const d = new DataTransfer(); d.items.add(new File([b], 'chek.png', { type: 'image/png' }));" +
        "const f = document.getElementById('rcF'); f.files = d.files; f.dispatchEvent(new Event('change')); });" +
        "})(); 0"
    );
    await(
      "document.querySelector('[name=liters]')?.value ?? document.getElementById('rcT')?.textContent",
      "\"41.24\"",
      90
    );
  }

  @Test
  public void journalReturnsOnlyNewRows() throws Exception {
    await("document.querySelectorAll('#nav button').length", "5");
    js("AstraNative.bgClear(); AstraNative.row('{\"t\":1000,\"v\":{\"cool\":60}}'); 0");
    js("AstraNative.row('{\"t\":2000,\"v\":{\"cool\":90}}'); 0");
    String count = ".trim().split('\\n').filter(Boolean).map(x => JSON.parse(x).v.cool).join()";
    assertEquals("\"60,90\"", js("AstraNative.bgSince('0')" + count));
    assertEquals("\"90\"", js("AstraNative.bgSince('1000')" + count));
    assertEquals("\"\"", js("AstraNative.bgSince('2000')" + count));
  }

  @Test
  public void unknownAddressIsNotTakenFromNetwork() throws Exception {
    await("document.querySelectorAll('#nav button').length", "5");
    js("fetch('missing.js').then(r => window.status404 = r.status, () => window.status404 = -1); 0");
    await("window.status404", "404");
  }

  private void await(String expression, String expected) throws Exception {
    await(expression, expected, 30);
  }

  private void await(String expression, String expected, int seconds) throws Exception {
    String last = "";
    for (
      long end = SystemClock.uptimeMillis() + seconds * 1000L;
      SystemClock.uptimeMillis() < end;
      SystemClock.sleep(200)
    ) {
      last = js(expression);
      if (expected.equals(last)) return;
    }
    fail(expression + " → " + last + ", очікувалось " + expected);
  }

  private String js(String code) throws Exception {
    CompletableFuture<String> result = new CompletableFuture<>();
    screen.runOnUiThread(() -> screen.web.evaluateJavascript(code, result::complete));
    return result.get(10, TimeUnit.SECONDS);
  }

  private static void shell(String command) {
    try {
      InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command).close();
      SystemClock.sleep(500);
    } catch (java.io.IOException e) {
      throw new AssertionError(e);
    }
  }
}
