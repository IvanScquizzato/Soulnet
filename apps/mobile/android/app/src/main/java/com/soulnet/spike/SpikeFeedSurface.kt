package com.soulnet.spike

import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.view.Choreographer
import android.view.MotionEvent
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.ViewGroup
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// Spike Soulnet: la superficie y el hilo de render de la feed.
// Una SurfaceView detrás de la vista de React (que en ese modo es transparente), con su propio hilo de render: el hilo
// sigue a Choreographer y en cada cuadro llama a nFrame (native/skia/SpikeFeedThread.cpp), que procesa la cola, lee la
// última posición del scroll y dibuja directamente en la superficie, con el renderer propio (Vulkan, SpikeVk.h).
// Pide su frecuencia para su superficie (Surface.setFrameRate, Android 11 o más).
object SpikeFeedSurface {
  init {
    System.loadLibrary("rnskia")
  }

  @JvmStatic external fun nSurface(surface: Surface?)
  @JvmStatic external fun nRelease(end: Boolean)
  // (novena prueba, vdyn 2) devuelve el tamaño pedido para la superficie: 0 nada, 900 el 0,9 de la vista, 1000 la vista
  @JvmStatic external fun nFrame(ns: Long): Int
  @JvmStatic external fun nPace(ns: Double)
  @JvmStatic external fun nScroll(ns: Long, y: Double)
  @JvmStatic external fun nTouch(on: Boolean)

  // (demlanz) el dedo toca o se levanta; se avisa antes de que lo reciba la lista
  fun touch(action: Int) {
    if (action == MotionEvent.ACTION_DOWN) nTouch(true)
    else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) nTouch(false)
  }

  // (scroll parejo) con pace, los cuadros van a la frecuencia pedida aunque la pantalla cambie sola a otra más alta, y la
  // posición del scroll se anota con la hora del cuadro, cuando el hilo de UI ya lo terminó (con el lanzamiento calculado)
  @Volatile var pace = true
  private var lastNs = 0L
  private var scroller: java.lang.ref.WeakReference<android.widget.ScrollView>? = null
  private var sampling = false
  private fun findScroll(v: android.view.View?): android.widget.ScrollView? {
    if (v is android.widget.ScrollView && v.isShown && v.height > 0) return v
    if (v is ViewGroup) for (k in 0 until v.childCount) findScroll(v.getChildAt(k))?.let { return it }
    return null
  }
  private val sample = object : Choreographer.FrameCallback {
    override fun doFrame(ns: Long) {
      if (!sampling) return
      Choreographer.getInstance().postFrameCallback(this)
      main.postAtFrontOfQueue {
        var s = scroller?.get()
        if (s == null || !s.isAttachedToWindow) {
          s = findScroll(MainActivity.current?.findViewById(android.R.id.content))
          scroller = s?.let { java.lang.ref.WeakReference(it) }
        }
        if (s != null) nScroll(ns, s.scrollY / s.resources.displayMetrics.density.toDouble())
      }
    }
  }

  private var thread: HandlerThread? = null
  private var handler: Handler? = null
  private var view: SurfaceView? = null
  private var surface: Surface? = null
  private var hz = 60f
  // (solo en el hilo de render)
  private var running = false

  private val frame = object : Choreographer.FrameCallback {
    override fun doFrame(ns: Long) {
      if (!running) return
      Choreographer.getInstance().postFrameCallback(this)
      if (pace && ns - lastNs < 0.75e9 / hz) return
      lastNs = ns
      val req = nFrame(ns)
      if (req != 0) resize(req)
    }
  }

  // (en el hilo de render)
  private fun run(on: Boolean) {
    val ch = Choreographer.getInstance()
    ch.removeFrameCallback(frame)
    running = on
    if (on) ch.postFrameCallback(frame)
  }

  // (vdyn 2) achicar o volver a agrandar la superficie (en el hilo principal); el sistema la agranda a la vista
  private val main = Handler(android.os.Looper.getMainLooper())
  private fun resize(req: Int) {
    main.post {
      val v = view ?: return@post
      if (req >= 1000) v.holder.setSizeFromLayout()
      else if (v.width > 0 && v.height > 0) v.holder.setFixedSize(v.width * req / 1000, v.height * req / 1000)
    }
  }

  private fun applyRate() {
    val s = surface ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && s.isValid) {
      try {
        s.setFrameRate(hz, if (pace) Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE else Surface.FRAME_RATE_COMPATIBILITY_DEFAULT)
      } catch (_: Exception) {
      }
    }
  }

  // (en el hilo principal)
  fun start(a: MainActivity, rate: Float) {
    hz = rate
    nPace(1e9 / rate)
    if (!sampling) {
      sampling = true
      Choreographer.getInstance().postFrameCallback(sample)
    }
    if (view != null) {
      applyRate()
      return
    }
    val t = HandlerThread("sn.render", Process.THREAD_PRIORITY_DISPLAY)
    t.start()
    val h = Handler(t.looper)
    thread = t
    handler = h
    val sv = SurfaceView(a)
    sv.holder.addCallback(object : SurfaceHolder.Callback {
      override fun surfaceCreated(holder: SurfaceHolder) {}

      override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        val s = holder.surface
        surface = s
        applyRate()
        h.post {
          nSurface(s)
          run(true)
        }
      }

      override fun surfaceDestroyed(holder: SurfaceHolder) {
        surface = null
        // (se espera a que el hilo de render suelte la superficie antes de que desaparezca)
        val done = CountDownLatch(1)
        h.post {
          run(false)
          nRelease(false)
          done.countDown()
        }
        done.await(500, TimeUnit.MILLISECONDS)
      }
    })
    val root = a.findViewById<ViewGroup>(android.R.id.content)
    root.addView(sv, 0, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    view = sv
  }

  fun stop() {
    sampling = false
    Choreographer.getInstance().removeFrameCallback(sample)
    scroller = null
    val sv = view ?: return
    (sv.parent as? ViewGroup)?.removeView(sv)
    view = null
    val h = handler
    val t = thread
    handler = null
    thread = null
    // (se espera a que el hilo de render suelte todo: el próximo puede empezar enseguida)
    val done = CountDownLatch(1)
    if (h == null || !h.post {
        run(false)
        nRelease(true)
        done.countDown()
      }) done.countDown()
    done.await(1000, TimeUnit.MILLISECONDS)
    t?.quitSafely()
  }
}
