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
    await("document.fonts.check('16px \"Inter Variable\"', 'Їжак')", "true");
  }

  @Test
  public void receiptReaderIsBundled() throws Exception {
    await("document.querySelectorAll('#nav button').length", "5");
    js(
      "Promise.all(['worker.min.js','pol.traineddata.gz','tesseract-core-simd-lstm.wasm.js']" +
        ".map(f => fetch('ocr/' + f).then(r => r.arrayBuffer()).then(b => b.byteLength > 50000)))" +
        ".then(r => window.ocr = r.every(Boolean), () => window.ocr = false); 0"
    );
    await("window.ocr", "true");
  }

  @Test
  public void unknownAddressIsNotTakenFromNetwork() throws Exception {
    await("document.querySelectorAll('#nav button').length", "5");
    js("fetch('missing.js').then(r => window.status404 = r.status, () => window.status404 = -1); 0");
    await("window.status404", "404");
  }

  private void await(String expression, String expected) throws Exception {
    String last = "";
    for (long end = SystemClock.uptimeMillis() + 30000; SystemClock.uptimeMillis() < end; SystemClock.sleep(200)) {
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
