package com.soulnet.spike

import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    setTheme(R.style.AppTheme);
    super.onCreate(null)
    current = this
    // Prueba de rendimiento: la pantalla siempre encendida mientras corre, y a la frecuencia que pide la corrida
    // (?hz=60 o 120 en la URL; sin pedir, Android eligió 60 Hz en las dos primeras pruebas)
    window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    applyRate(hzOf(intent))
  }

  override fun onNewIntent(intent: android.content.Intent) {
    super.onNewIntent(intent)
    applyRate(hzOf(intent))
  }

  override fun dispatchTouchEvent(ev: android.view.MotionEvent): Boolean {
    SpikeFeedSurface.touch(ev.actionMasked)
    return super.dispatchTouchEvent(ev)
  }

  override fun onDestroy() {
    if (current === this) current = null
    super.onDestroy()
  }

  private fun hzOf(i: android.content.Intent?): Float {
    // (desde el ícono y con ver, 120 si no se pide otra, como HZ en App.js; las pruebas y verificaciones siguen en 60)
    val d = i?.data
    return d?.getQueryParameter("hz")?.toFloatOrNull() ?: if (d == null || d.host == "ver") 120f else 60f
  }

  // el modo de la pantalla con esa frecuencia (y la misma resolución)
  fun applyRate(hz: Float) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    val cur = display?.mode
    val mode = display?.supportedModes?.filter { cur == null || (it.physicalWidth == cur.physicalWidth && it.physicalHeight == cur.physicalHeight) }
      ?.minByOrNull { kotlin.math.abs(it.refreshRate - hz) }
    if (mode != null) {
      window.attributes = window.attributes.apply {
        preferredDisplayModeId = mode.modeId
        preferredRefreshRate = mode.refreshRate
      }
    }
    currentRate = hz
  }

  companion object {
    @JvmStatic var current: MainActivity? = null
    @JvmStatic var currentRate: Float = 60f
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
