// Spike Soulnet: el hilo de render de la feed (SpikeFeedSurface.kt). Una SurfaceView con un hilo que sigue a Choreographer:
// en cada cuadro, el renderer propio (SpikeVk.h) procesa la cola (subida al atlas y programas), lee la posición del scroll
// que dejó el hilo de UI y dibuja en la superficie.
#ifdef SN_PGO_GEN
extern "C" { int __llvm_profile_write_file(void); void __llvm_profile_set_filename(const char *); }
#endif
#include <jni.h>

#include <android/native_window.h>
#include <android/native_window_jni.h>

#include <mutex>

#include "SpikeFeed.h"
#include "SpikeVk.h"

namespace {

ANativeWindow *g_nw = nullptr;  // (solo en el hilo de render)

void releaseWindow() {
  snfeed::VkR::get().release(false);
  if (g_nw) ANativeWindow_release(g_nw);
  g_nw = nullptr;
}

} // namespace

// (todas se llaman desde el hilo de render)
extern "C" JNIEXPORT void JNICALL Java_com_soulnet_spike_SpikeFeedSurface_nSurface(JNIEnv *env, jclass, jobject surface) {
  releaseWindow();
  if (!surface) return;
  g_nw = ANativeWindow_fromSurface(env, surface);
  if (g_nw) snfeed::VkR::get().surface(g_nw);
}

// end: el hilo termina (el atlas es suyo: se suelta acá, junto con los programas y la cola)
extern "C" JNIEXPORT void JNICALL Java_com_soulnet_spike_SpikeFeedSurface_nRelease(JNIEnv *, jclass, jboolean end) {
  releaseWindow();
  if (!end) return;
  auto &E = snfeed::Engine::get();
  {
    std::lock_guard<std::mutex> q(E.qmu);
    E.queue.clear();
    E.queueBytes = 0;
  }
  std::lock_guard<std::mutex> g(E.mu);
  E.clearAll();
  snfeed::VkR::get().release(true);
}

// (scroll parejo) el período pedido, y la posición del scroll (dp) con la hora del cuadro del hilo de UI que la dejó
extern "C" JNIEXPORT void JNICALL Java_com_soulnet_spike_SpikeFeedSurface_nPace(JNIEnv *, jclass, jdouble ns) { snfeed::Engine::get().paceNs.store(ns); }
extern "C" JNIEXPORT void JNICALL Java_com_soulnet_spike_SpikeFeedSurface_nScroll(JNIEnv *, jclass, jlong ns, jdouble y) {
  snfeed::Engine::get().putY(static_cast<double>(ns), y);
}

// (demlanz) hay un dedo en la pantalla, desde el hilo de UI (MainActivity.kt)
extern "C" JNIEXPORT void JNICALL Java_com_soulnet_spike_SpikeFeedSurface_nTouch(JNIEnv *, jclass, jboolean on) { snfeed::Engine::get().dedo.store(on == JNI_TRUE); }

// (novena prueba, vdyn 2) devuelve el tamaño que pide el renderer propio para la superficie: 0 nada; 900, 0,9 de la
// pantalla (setFixedSize); 1000, la pantalla entera (setSizeFromLayout)
extern "C" JNIEXPORT jint JNICALL Java_com_soulnet_spike_SpikeFeedSurface_nFrame(JNIEnv *, jclass, jlong ns) {
  snfeed::VkR::get().frame(ns);
  return snfeed::VkR::get().takeFixReq();
}
