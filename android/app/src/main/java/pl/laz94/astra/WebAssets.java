package pl.laz94.astra;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.*;
import java.io.*;
import java.util.*;

/**
 * Віддає сторінку програми з самого застосунку, а не з мережі.
 *
 * <p>Адреса лишається тією самою, що й на сайті, тому дані, збережені старими версіями, нікуди не діваються.
 * Заодно мости до Bluetooth бачить лише код, підписаний разом із застосунком: підмінити його з мережі не можна.
 */
final class WebAssets {

  private static final String SCHEME = "https",
    HOST = "laz94.github.io",
    BASE = "/astra-monitor/";
  static final String HOME = SCHEME + "://" + HOST + BASE;
  private static final Map<String, String> TYPES = new HashMap<>();

  static {
    TYPES.put("html", "text/html");
    TYPES.put("js", "text/javascript");
    TYPES.put("css", "text/css");
    TYPES.put("json", "application/json");
    TYPES.put("webmanifest", "application/manifest+json");
    TYPES.put("webp", "image/webp");
    TYPES.put("png", "image/png");
    TYPES.put("woff2", "font/woff2");
  }

  private final AssetManager assets;

  WebAssets(AssetManager assets) {
    this.assets = assets;
  }

  static boolean owns(Uri u) {
    String path = u == null ? null : u.getPath();
    return path != null && SCHEME.equals(u.getScheme()) && HOST.equals(u.getHost()) && path.startsWith(BASE);
  }

  /** Відповідь для власних адрес. {@code null} для чужих: ними займається WebView і політика безпеки сторінки. */
  WebResourceResponse serve(WebResourceRequest request) {
    if (!owns(request.getUrl())) return null;
    String file = request.getUrl().getPath().substring(BASE.length());
    if (file.isEmpty()) file = "index.html";
    String extension = file.substring(file.lastIndexOf('.') + 1);
    String type = TYPES.getOrDefault(extension, "application/octet-stream");
    String charset = type.startsWith("text/") ? "utf-8" : null;
    try {
      InputStream body = assets.open("web/" + file);
      return new WebResourceResponse(type, charset, 200, "OK", Collections.emptyMap(), body);
    } catch (IOException e) {
      InputStream empty = new ByteArrayInputStream(new byte[0]);
      return new WebResourceResponse(type, charset, 404, "Not Found", Collections.emptyMap(), empty);
    }
  }
}
