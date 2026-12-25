// Arrastra un dedo sobre la pantalla escribiendo eventos en /dev/input (un solo proceso, sin "input swipe").
// inject <dev> scroll <secs> <px_por_s> <alto_px>   la mitad del tiempo baja el contenido y la otra mitad sube
// inject <dev> fling <n> <alto_px>                  n deslizamientos rápidos (90 ms), la mitad para cada lado
#include <fcntl.h>
#include <linux/input.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

static int fd;
static int K = 16;          // unidades del panel por px (17280/1080)
static int X = 540;
static int tid = 100;

static void ev(int type, int code, int value) {
  struct input_event e;
  memset(&e, 0, sizeof e);
  e.type = type; e.code = code; e.value = value;
  write(fd, &e, sizeof e);
}
static void syn(void) { ev(EV_SYN, SYN_REPORT, 0); }
static void down(int y) {
  ev(EV_ABS, ABS_MT_SLOT, 0);
  ev(EV_ABS, ABS_MT_TRACKING_ID, tid++);
  ev(EV_ABS, ABS_MT_POSITION_X, X * K);
  ev(EV_ABS, ABS_MT_POSITION_Y, y * K);
  ev(EV_ABS, ABS_MT_TOUCH_MAJOR, 8);
  ev(EV_ABS, ABS_MT_PRESSURE, 60);
  ev(EV_KEY, BTN_TOUCH, 1);
  syn();
}
static void move(int y) { ev(EV_ABS, ABS_MT_POSITION_Y, y * K); syn(); }
static void up(void) { ev(EV_ABS, ABS_MT_TRACKING_ID, -1); ev(EV_KEY, BTN_TOUCH, 0); syn(); }

static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
static void until(double t) {
  struct timespec ts; ts.tv_sec = (time_t)t; ts.tv_nsec = (long)((t - ts.tv_sec) * 1e9);
  clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &ts, NULL);
}

int main(int argc, char **argv) {
  if (argc < 4) { fprintf(stderr, "uso\n"); return 1; }
  fd = open(argv[1], O_WRONLY);
  if (fd < 0) { perror("open"); return 1; }
  const double dt = 1.0 / 120;
  if (!strcmp(argv[2], "scroll")) {
    double secs = atof(argv[3]), speed = atof(argv[4]);
    int H = atoi(argv[5]);
    int top = H * 25 / 100, bot = H * 75 / 100;
    double t0 = now(), t = t0;
    while (t - t0 < secs) {
      int dir = (t - t0) < secs / 2 ? -1 : 1;   // -1: el dedo sube (el contenido baja)
      double y = dir < 0 ? bot : top;
      down((int)y);
      for (;;) {
        t += dt; until(t);
        y += dir * speed * dt;
        if (y < top || y > bot || t - t0 >= secs) break;
        move((int)y);
        int nd = (t - t0) < secs / 2 ? -1 : 1;
        if (nd != dir) break;
      }
      up();
      t += dt; until(t);
    }
  } else if (!strcmp(argv[2], "fling")) {
    int n = atoi(argv[3]); int H = atoi(argv[4]);
    for (int i = 0; i < n; i++) {
      int dir = i < n / 2 ? -1 : 1;
      double y0 = dir < 0 ? H * 0.8 : H * 0.2, y1 = dir < 0 ? H * 0.2 : H * 0.8;
      double t = now();
      down((int)y0);
      for (int s = 1; s <= 11; s++) { t += 0.09 / 11; until(t); move((int)(y0 + (y1 - y0) * s / 11)); }
      up();
      until(t + 1.4);
    }
  }
  close(fd);
  return 0;
}
