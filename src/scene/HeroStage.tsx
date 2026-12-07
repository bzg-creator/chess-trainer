import { useEffect, useRef, useState } from 'react';
import type { HeroHandle } from './HeroScene.ts';

type Mode = 'auto' | 'static' | 'capture';

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Решает, показывать ли живую сцену. Телефон, reduced motion и сбой WebGL получают статичный кадр. */
function wantsLive(mode: Mode): boolean {
  if (mode === 'capture') return true;
  if (mode === 'static') return false;
  if (window.matchMedia('(max-width: 767px)').matches) return false;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  return webglAvailable();
}

export default function HeroStage({ mode, framing = 'wide' }: { mode: Mode; framing?: 'wide' | 'narrow' }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(() => wantsLive(mode));
  const [state, setState] = useState<'loading' | 'moving' | 'settled' | 'static'>(live ? 'loading' : 'static');

  useEffect(() => {
    if (!live || !canvasRef.current) return;
    let handle: HeroHandle | null = null;
    let cancelled = false;
    import('./HeroScene.ts')
      .then(({ createHeroScene }) => {
        if (cancelled || !canvasRef.current) return;
        handle = createHeroScene(canvasRef.current, {
          animate: mode !== 'capture',
          framing,
          onFirstFrame: () => setState(mode === 'capture' ? 'settled' : 'moving'),
          onSettled: () => setState('settled'),
        });
      })
      .catch((err) => {
        console.warn('Сцена недоступна, показываю статичный кадр', err);
        setLive(false);
        setState('static');
      });
    return () => {
      cancelled = true;
      handle?.dispose();
    };
  }, [live, mode, framing]);

  return (
    <div className={`stage stage--${mode}`} data-scene={state} aria-hidden="true">
      {live ? (
        <canvas ref={canvasRef} className={`stage__canvas ${state === 'loading' ? '' : 'is-on'}`} />
      ) : (
        <picture className="stage__still">
          <source media="(max-width: 767px)" srcSet="/hero/hero-narrow.jpg" />
          <img src="/hero/hero-wide.jpg" alt="" decoding="async" />
        </picture>
      )}
    </div>
  );
}
