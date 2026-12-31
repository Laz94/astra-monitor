package pl.laz94.astra;

import static org.junit.Assert.*;

import java.util.List;
import org.junit.Test;

public class ElmClientTest {

  @Test
  public void joinsMultiFrameReply() {
    List<int[]> replies = ElmClient.parse("7E8100A490201020304\r7E82105060708000000\r");
    assertEquals(1, replies.size());
    assertArrayEquals(new int[] { 0x49, 2, 1, 2, 3, 4, 5, 6, 7, 8 }, replies.get(0));
  }

  @Test
  public void ignoresServiceText() {
    for (String t : new String[] { "NO DATA", "SEARCHING...", "?", "", "7E8", null }) {
      assertTrue(ElmClient.parse(t).isEmpty());
    }
  }

  @Test
  public void buildsFaultCode() {
    assertEquals("P2453", ElmClient.code(0x24, 0x53));
    assertEquals("U0121", ElmClient.code(0xC1, 0x21));
  }
}
