// Elementos de Post y Alrededor, en % de su referencia (el post o la caja del contenedor).
// Cada elemento es una caja que lleva el elemento y, si tiene algo dentro, una caja recortada por su forma
// (o por sus letras, en un campo de texto) con lo de adentro. Las animaciones mueven la caja entera.
import { createContext, memo, useContext, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { kidsOf } from '@soulnet/model/tree';
import { layerCss, lookCss, resolveTS, containerCss, groupCss } from '../render/look.js';
import { register, unregister } from '../render/anim.js';
import { setLetterMask, onFonts, fontsVersion } from '../render/letters.js';
import { useFiles, resolveAssets } from '../app/files.js';

// "Mostrar solo": (elemento) -> { dim: atenuar todo, anc: atenuar solo su dibujo (es un contenedor del aislado) }
export const SoloCtx = createContext(null);

function Layer({ l, s, assets }) {
  const g = useRef(null);
  const el = useRef(null);
  const clip = useRef(null);
  const kids = kidsOf(s, l);
  const solo = useContext(SoloCtx);
  const sd = solo ? solo(l) : null;
  const fv = useSyncExternalStore(onFonts, fontsVersion, fontsVersion);
  const animKey = l.anims ? JSON.stringify(l.anims) : '';
  const hasKids = kids.length > 0;

  // animaciones: en un grupo (que no se ve), el cambio de color tiñe todo lo de adentro
  useLayoutEffect(() => {
    const gEl = g.current;
    register(gEl, l.kind === 'group' ? clip.current || el.current : el.current, l.anims);
    return () => unregister(gEl);
  }, [animKey, l.kind, hasKids]); // eslint-disable-line react-hooks/exhaustive-deps

  // en un campo de texto, lo de adentro solo se ve dentro de sus letras
  useLayoutEffect(() => {
    if (l.kind === 'text' && hasKids && clip.current && el.current) setLetterMask(clip.current, el.current);
  });
  useLayoutEffect(() => {
    if (l.kind !== 'text' || !hasKids || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => { if (clip.current && el.current) setLetterMask(clip.current, el.current); });
    ro.observe(el.current);
    return () => ro.disconnect();
  }, [l.kind, hasKids, fv]);

  const anc = sd && sd.anc ? 'sdim' : undefined;
  let body;
  if (l.kind === 'group') body = <div ref={el} style={{ display: 'none' }} />;
  else if (l.kind === 'text') {
    body = <div ref={el} className={anc} style={{ ...lookCss(resolveTS(s, l.ts), l.align, s.leading), ...layerCss(l) }}>{l.text}</div>;
  } else body = <div ref={el} className={anc} style={layerCss(l, assets)} />;
  return (
    <div ref={g} className={sd && sd.dim ? 'sdim' : undefined} style={groupCss(l)}>
      {body}
      {hasKids && (
        <div ref={clip} style={containerCss(l)}>
          <LayerList list={kids} s={s} assets={assets} />
        </div>
      )}
    </div>
  );
}

// `assets`: las imágenes (a1 → URL, o referencia "file:<id>" que se pasa a su URL firmada; se vuelve a dibujar si cambia)
export const LayerList = memo(function LayerList({ list, s, assets }) {
  useFiles();
  const res = resolveAssets(assets);
  return list.map((l) => <Layer key={l.id} l={l} s={s} assets={res} />);
});
