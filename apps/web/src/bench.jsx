// Referencia de la prueba de rendimiento (docs/tecnologia.md, "Prueba de rendimiento"): las mismas feeds que la app de
// Skia (apps/mobile/src/data/gen.js), dibujadas con el renderer web, para medirlas en Chrome del mismo celular.
// ?feed=mezclada|extrema|varios|b20…|samples  &run=60 (segundos de scroll automático)  &shot=i (el post i al centro, quieto)
import './benchclock.js';
import { StrictMode, useEffect, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import FeedView from './app/FeedView.jsx';
import { PostCard, AroundBehind } from './components/Post.jsx';
import { cleanGallery } from '@soulnet/model/clean';
import { feed } from '../../mobile/src/data/gen.js';
import './styles.css';
import './app/app.css';

const q = new URLSearchParams(location.search);
const SPEED = 800; // px por segundo, como en la app

function Bench() {
  const ref = useRef(null);
  const posts = useMemo(() => feed(q.get('feed') || 'mezclada'), []);
  const items = useMemo(() => posts.map((p) => ({
    key: p.key, s: p.s, assets: p.assets,
    node: (
      <>
        <AroundBehind s={p.s} assets={p.assets || null} />
        <PostCard s={p.s} meta={p} runs={p.runs} gallery={cleanGallery(p.gallery, p.runs)} media={p.media} assets={p.assets || null} />
      </>
    ),
  })), [posts]);

  useEffect(() => {
    const st = () => ref.current && ref.current.stage();
    const out = (window.__bench = { state: 'ready' });
    if (q.has('shot')) {
      setTimeout(() => ref.current.center(posts[+q.get('shot')].key), 800);
      return undefined;
    }
    const secs = +(q.get('run') || 0);
    if (!secs) return undefined;
    // cuadros: intervalo entre requestAnimationFrame (a 60 Hz, 16.7 ms)
    let rec = null;
    let auto = false;
    let dir = 1;
    let last = 0;
    let raf = 0;
    const loop = (t) => {
      const dt = last ? t - last : 0;
      last = t;
      const s = st();
      if (auto && s && dt) {
        const max = s.scrollHeight - s.clientHeight;
        let y = s.scrollTop + dir * SPEED * (dt / 1000);
        if (y >= max) { y = max; dir = -1; }
        if (y <= 0) { y = 0; dir = 1; }
        s.scrollTop = y;
      }
      if (rec && dt) {
        rec.n++; rec.ms += dt;
        if (dt > rec.worst) rec.worst = dt;
        const lost = Math.round(dt / (1000 / 60)) - 1;
        if (lost > 0) rec.dropped += lost;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const start = () => { rec = { n: 0, ms: 0, worst: 0, dropped: 0 }; };
    const stop = () => {
      const r = rec;
      rec = null;
      return { frames: r.n, secs: +(r.ms / 1000).toFixed(1), fps: +(r.n / (r.ms / 1000)).toFixed(1), dropped: r.dropped, droppedPct: +((100 * r.dropped) / (r.n + r.dropped)).toFixed(1), worstMs: +r.worst.toFixed(1) };
    };
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    (async () => {
      await wait(4000);
      // 3 s de arrastres antes de medir (el celular sale de reposo), como en la app
      out.state = 'warm';
      await wait(3000);
      out.state = 'scroll';
      start();
      // (el scroll lo hacen arrastres reales desde la PC: apps/mobile/tools/bench.mjs)
      await wait(secs * 1000);
      out.scroll = stop();
      out.state = 'fling';
      start();
      await wait(+(q.get('fling') || 16) * 1000);
      out.fling = stop();
      out.mem = performance.memory ? { usedMB: +(performance.memory.usedJSHeapSize / 1e6).toFixed(1) } : null;
      out.state = 'done';
    })();
    return () => cancelAnimationFrame(raf);
  }, [posts]);

  return <FeedView ref={ref} items={items} padTop={26} />;
}

createRoot(document.getElementById('root')).render(<StrictMode><Bench /></StrictMode>);
