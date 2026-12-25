package com.soulnet.spike

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

// Spike Soulnet: cambiar la frecuencia de la pantalla desde JS (la resolución dinámica pasa de 120 a 60 Hz y vuelve).
class SpikeModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "SpikeNative"

  @ReactMethod
  fun setRefreshRate(hz: Double) {
    val a = MainActivity.current ?: return
    a.runOnUiThread { a.applyRate(hz.toFloat()) }
  }

  // La SurfaceView con su hilo de render propio (SpikeFeedSurface), a la frecuencia pedida
  @ReactMethod
  fun feedSurface(on: Boolean, hz: Double, pace: Boolean) {
    val a = MainActivity.current ?: return
    a.runOnUiThread {
      SpikeFeedSurface.pace = pace
      if (on) SpikeFeedSurface.start(a, hz.toFloat()) else SpikeFeedSurface.stop()
    }
  }
}

class SpikePackage : ReactPackage {
  override fun createNativeModules(ctx: ReactApplicationContext): List<NativeModule> = listOf(SpikeModule(ctx))
  override fun createViewManagers(ctx: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
