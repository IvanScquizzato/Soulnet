// Arrastra un dedo por la pantalla desde un solo proceso (app_process, como shell), inyectando MotionEvents a 120 Hz.
// Pasa por el InputDispatcher como un toque real (con el "touch boost" del sistema), sin arrancar un proceso por arrastre.
//   app_process -cp /data/local/tmp/inject.dex / Inject scroll <segundos> <px_por_s> <ancho> <alto>
//   app_process -cp /data/local/tmp/inject.dex / Inject fling <n> <ancho> <alto>
//   app_process -cp /data/local/tmp/inject.dex / Inject range <segundos> <px_por_s> <ancho> <alto> <fr> <recorrido_px>
//     (décima prueba, paso 1: ida y vuelta sobre el mismo tramo; da la vuelta cada recorrido_px de dedo)
//   app_process -cp /data/local/tmp/inject.dex / Inject list <segundos> <ancho> <y0:y1:ms:pausa,...>
//     (duodécima prueba: una lista de deslizamientos, en px y ms; levanta el dedo entre uno y otro)
//   app_process -cp /data/local/tmp/inject.dex / Inject nv <segundos> <ancho> <alto> <archivo> <pausa_ms>
//     (decimocuarta prueba, "nuevos y vistos": lanzamientos seguidos, como los de fling, en la dirección que dice el
//     archivo que escribe la app: 1, el contenido baja; 2, sube; 0, quieto; 9, terminar)
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.InputEvent;
import android.view.MotionEvent;
import java.lang.reflect.Method;
import java.util.concurrent.locks.LockSupport;

public class Inject {
  static Object im;
  static Method inj;
  static long downAt;
  static float X;

  static void init() throws Exception {
    try {
      Class<?> c = Class.forName("android.hardware.input.InputManagerGlobal");
      im = c.getMethod("getInstance").invoke(null);
    } catch (ClassNotFoundException e) {
      Class<?> c = Class.forName("android.hardware.input.InputManager");
      im = c.getMethod("getInstance").invoke(null);
    }
    inj = im.getClass().getMethod("injectInputEvent", InputEvent.class, int.class);
  }
  static void send(int action, float y) throws Exception {
    long now = SystemClock.uptimeMillis();
    if (action == MotionEvent.ACTION_DOWN) downAt = now;
    MotionEvent e = MotionEvent.obtain(downAt, now, action, X, y, 0);
    e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
    inj.invoke(im, e, 0);
    e.recycle();
  }
  static long t;
  static void tick(long ns) { t += ns; long d; while ((d = t - System.nanoTime()) > 0) LockSupport.parkNanos(d); }

  static char read(String f) {
    try (java.io.FileInputStream s = new java.io.FileInputStream(f)) { int c = s.read(); return c < 0 ? '0' : (char) c; } catch (Exception e) { return '0'; }
  }

  public static void main(String[] a) throws Exception {
    init();
    final long dt = 1_000_000_000L / 120;
    t = System.nanoTime();
    if (a[0].equals("scroll")) {
      double secs = Double.parseDouble(a[1]), speed = Double.parseDouble(a[2]);
      X = Integer.parseInt(a[3]) / 2f;
      int H = Integer.parseInt(a[4]);
      double fr = a.length > 5 ? Double.parseDouble(a[5]) : 0.25;
      double top = H * fr, bot = H * (1 - fr);
      long t0 = t, end = t0 + (long) (secs * 1e9), half = t0 + (long) (secs * 5e8);
      while (t < end) {
        int dir = t < half ? -1 : 1; // -1: el dedo sube (el contenido baja)
        double y = dir < 0 ? bot : top;
        send(MotionEvent.ACTION_DOWN, (float) y);
        for (;;) {
          tick(dt);
          y += dir * speed / 120;
          if (y < top || y > bot || t >= end || (t < half ? -1 : 1) != dir) break;
          send(MotionEvent.ACTION_MOVE, (float) y);
        }
        send(MotionEvent.ACTION_UP, (float) y);
        tick(dt);
      }
    } else if (a[0].equals("range")) {
      double secs = Double.parseDouble(a[1]), speed = Double.parseDouble(a[2]);
      X = Integer.parseInt(a[3]) / 2f;
      int H = Integer.parseInt(a[4]);
      double fr = Double.parseDouble(a[5]), travel = Double.parseDouble(a[6]);
      double top = H * fr, bot = H * (1 - fr);
      long end = t + (long) (secs * 1e9);
      int dir = -1; // -1: el dedo sube (el contenido avanza)
      double done = 0;
      while (t < end) {
        double y = dir < 0 ? bot : top;
        send(MotionEvent.ACTION_DOWN, (float) y);
        for (;;) {
          tick(dt);
          y += dir * speed / 120;
          done += speed / 120;
          if (y < top || y > bot || t >= end || done >= travel) break;
          send(MotionEvent.ACTION_MOVE, (float) y);
        }
        send(MotionEvent.ACTION_UP, (float) y);
        tick(dt);
        if (done >= travel) { done = 0; dir = -dir; }
      }
    } else if (a[0].equals("nv")) {
      long end = t + (long) (Double.parseDouble(a[1]) * 1e9);
      X = Integer.parseInt(a[2]) / 2f;
      int H = Integer.parseInt(a[3]);
      double pause = Double.parseDouble(a[5]);
      while (t < end) {
        char c = read(a[4]);
        if (c == '9') break;
        if (c != '1' && c != '2') { tick(16_000_000L); continue; }
        double y0 = c == '1' ? H * 0.8 : H * 0.2, y1 = c == '1' ? H * 0.2 : H * 0.8;
        send(MotionEvent.ACTION_DOWN, (float) y0);
        for (int s = 1; s <= 11; s++) { tick(90_000_000L / 11); send(MotionEvent.ACTION_MOVE, (float) (y0 + (y1 - y0) * s / 11)); }
        send(MotionEvent.ACTION_UP, (float) y1);
        // (la pausa, mirando el archivo: al llegar al final no hay otro lanzamiento)
        long until = t + (long) (pause * 1e6);
        while (t < until && read(a[4]) == c) tick(16_000_000L);
      }
    } else if (a[0].equals("list")) {
      X = Integer.parseInt(a[2]) / 2f;
      for (String it : a[3].split(",")) {
        String[] v = it.split(":");
        double y0 = Double.parseDouble(v[0]), y1 = Double.parseDouble(v[1]), ms = Double.parseDouble(v[2]), pause = Double.parseDouble(v[3]);
        int n = Math.max(2, (int) Math.round(ms * 120 / 1000));
        send(MotionEvent.ACTION_DOWN, (float) y0);
        for (int s = 1; s <= n; s++) { tick((long) (ms * 1e6 / n)); send(MotionEvent.ACTION_MOVE, (float) (y0 + (y1 - y0) * s / n)); }
        send(MotionEvent.ACTION_UP, (float) y1);
        tick((long) (pause * 1e6));
      }
    } else {
      int n = Integer.parseInt(a[1]);
      X = Integer.parseInt(a[2]) / 2f;
      int H = Integer.parseInt(a[3]);
      for (int i = 0; i < n; i++) {
        int dir = i < n / 2 ? -1 : 1;
        double y0 = dir < 0 ? H * 0.8 : H * 0.2, y1 = dir < 0 ? H * 0.2 : H * 0.8;
        send(MotionEvent.ACTION_DOWN, (float) y0);
        for (int s = 1; s <= 11; s++) { tick(90_000_000L / 11); send(MotionEvent.ACTION_MOVE, (float) (y0 + (y1 - y0) * s / 11)); }
        send(MotionEvent.ACTION_UP, (float) y1);
        tick(1_400_000_000L);
      }
    }
  }
}
