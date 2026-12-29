/**
 * Generative backdrop: slow contour currents drawn on a 2D canvas.
 * Cheap (one polyline per current, DPR capped), pauses when hidden, draws a
 * single still frame when the user prefers reduced motion.
 */
import { useEffect, useRef } from 'react';
import { useReducedMotion } from '../lib/hooks';

export function FlowField({ className, density = 26 }: { className?: string; density?: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx0 = canvas.getContext('2d');
    if (!ctx0) return;
    const ctx: CanvasRenderingContext2D = ctx0;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let raf = 0;
    let visible = true;
    let colors = readColors();

    function readColors() {
      const cs = getComputedStyle(document.documentElement);
      return {
        accent: cs.getPropertyValue('--accent').trim() || '#ff5c33',
        line: cs.getPropertyValue('--fg').trim() || '#ede7da',
      };
    }

    function resize() {
      const rect = canvas!.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reduced) draw(2.5);
    }

    function draw(t: number) {
      ctx.clearRect(0, 0, width, height);
      const count = Math.max(12, Math.min(density, Math.round(width / 30)));
      const step = width > 900 ? 10 : 7;
      for (let k = 0; k < count; k++) {
        const n = k / (count - 1);
        const baseY = height * (0.06 + n * 0.9);
        const amp = height * (0.055 + 0.035 * Math.sin(k * 1.7));
        const isAccent = k % 6 === 2;
        ctx.beginPath();
        for (let x = -step; x <= width + step; x += step) {
          const y =
            baseY +
            Math.sin(x * 0.0056 + t * 0.34 + k * 0.58) * amp +
            Math.sin(x * 0.0128 - t * 0.21 + k * 1.31) * amp * 0.34;
          if (x === -step) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = isAccent ? colors.accent : colors.line;
        ctx.globalAlpha = isAccent ? 0.34 : 0.105 - n * 0.03;
        ctx.lineWidth = isAccent ? 1.15 : 0.9;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    function frame(now: number) {
      if (!visible) return;
      draw(now / 1000);
      raf = requestAnimationFrame(frame);
    }

    function start() {
      cancelAnimationFrame(raf);
      if (reduced) {
        draw(2.5);
      } else {
        raf = requestAnimationFrame(frame);
      }
    }

    resize();
    start();

    const ro = new ResizeObserver(() => resize());
    ro.observe(canvas);
    const onVisibility = () => {
      visible = !document.hidden;
      if (visible) start();
      else cancelAnimationFrame(raf);
    };
    document.addEventListener('visibilitychange', onVisibility);
    const themeObserver = new MutationObserver(() => {
      colors = readColors();
      if (reduced) draw(2.5);
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('resize', resize);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      themeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', resize);
    };
  }, [reduced, density]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      aria-hidden="true"
      style={{
        display: 'block',
        width: '100%',
        height: '100%',
        maskImage: 'linear-gradient(90deg, transparent 0%, #000 12%, #000 88%, transparent 100%), linear-gradient(180deg, #000 35%, transparent 100%)',
        WebkitMaskImage: 'linear-gradient(90deg, transparent 0%, #000 12%, #000 88%, transparent 100%), linear-gradient(180deg, #000 35%, transparent 100%)',
        maskComposite: 'intersect',
        WebkitMaskComposite: 'source-in',
      }}
    />
  );
}
