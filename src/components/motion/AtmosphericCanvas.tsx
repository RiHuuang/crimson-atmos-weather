import React, { useEffect, useRef } from 'react';
import { describeWmoCode } from '../../lib/weatherUtils';

interface AtmosphericCanvasProps {
  weatherCode: number;
  isDay: boolean;
  className?: string;
  intensity?: 'hero' | 'subtle';
}

interface Drop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  isIce: boolean;
}

interface Orb {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
}

export const AtmosphericCanvas: React.FC<AtmosphericCanvasProps> = ({
  weatherCode,
  isDay,
  className = '',
  intensity = 'hero',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const info = describeWmoCode(weatherCode);
    const isRain = info.kind === 'rain' || info.kind === 'heavy-rain' || info.kind === 'storm';
    const isHeavy = info.kind === 'heavy-rain' || info.kind === 'storm';
    const isStorm = info.kind === 'storm';
    const isSnow = info.kind === 'snow';

    let width = 400;
    let height = 300;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(100, rect.width);
      height = Math.max(100, rect.height);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const dropCount = isRain ? (isHeavy ? 68 : 42) : isSnow ? 38 : 0;
    const drops: Drop[] = Array.from({ length: dropCount }, () => ({
      x: Math.random() * width * 1.2,
      y: Math.random() * height,
      len: isSnow ? 2 + Math.random() * 2.5 : isHeavy ? 22 + Math.random() * 24 : 12 + Math.random() * 16,
      speed: isSnow ? 0.6 + Math.random() * 1.1 : isHeavy ? 8 + Math.random() * 6 : 4.5 + Math.random() * 3.8,
      alpha: 0.14 + Math.random() * 0.36,
      isIce: Math.random() > 0.35,
    }));

    const orbs: Orb[] = Array.from({ length: 4 }, (_, i) => ({
      x: (i / 3) * width,
      y: height * (0.2 + Math.random() * 0.6),
      r: (intensity === 'hero' ? 110 : 75) + Math.random() * 90,
      vx: (Math.random() - 0.5) * 0.25,
      vy: (Math.random() - 0.5) * 0.14,
      phase: Math.random() * Math.PI * 2,
    }));

    let rafId = 0;
    let tick = 0;
    let lightningFlash = 0;

    const render = () => {
      tick += 0.014;
      ctx.clearRect(0, 0, width, height);

      // Ambient drifting maroon / rose nebula orbs
      for (let i = 0; i < orbs.length; i++) {
        const o = orbs[i];
        o.x += o.vx;
        o.y += o.vy;
        if (o.x < -o.r) o.x = width + o.r;
        if (o.x > width + o.r) o.x = -o.r;
        if (o.y < -o.r) o.y = height + o.r;
        if (o.y > height + o.r) o.y = -o.r;

        const breath = 1 + Math.sin(tick + o.phase) * 0.08;
        const grad = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, o.r * breath);
        if (info.kind === 'clear' && isDay && i === 0) {
          grad.addColorStop(0, 'rgba(243, 166, 142, 0.30)');
          grad.addColorStop(0.45, 'rgba(217, 56, 90, 0.14)');
          grad.addColorStop(1, 'rgba(128, 0, 32, 0)');
        } else if (i % 2 === 0) {
          grad.addColorStop(0, 'rgba(217, 56, 90, 0.22)');
          grad.addColorStop(0.55, 'rgba(128, 0, 32, 0.08)');
          grad.addColorStop(1, 'rgba(128, 0, 32, 0)');
        } else {
          grad.addColorStop(0, isRain ? 'rgba(124, 232, 255, 0.12)' : 'rgba(243, 166, 142, 0.15)');
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r * breath, 0, Math.PI * 2);
        ctx.fill();
      }

      // Abstract glowing diagonal rain streaks or soft snow
      if (isRain) {
        ctx.lineCap = 'round';
        for (const d of drops) {
          d.y += d.speed;
          d.x -= d.speed * 0.24;
          if (d.y > height + 30 || d.x < -30) {
            d.y = -20 - Math.random() * 60;
            d.x = Math.random() * width * 1.25;
          }
          const grad = ctx.createLinearGradient(d.x, d.y, d.x - d.len * 0.24, d.y + d.len);
          grad.addColorStop(0, 'rgba(243, 166, 142, 0)');
          grad.addColorStop(
            1,
            d.isIce
              ? `rgba(124, 232, 255, ${d.alpha})`
              : `rgba(243, 166, 142, ${d.alpha * 0.85})`
          );
          ctx.strokeStyle = grad;
          ctx.lineWidth = isHeavy ? 1.5 : 1.15;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x - d.len * 0.24, d.y + d.len);
          ctx.stroke();
        }
      } else if (isSnow) {
        for (const d of drops) {
          d.y += d.speed;
          d.x += Math.sin(tick + d.y * 0.03) * 0.45;
          if (d.y > height + 10) {
            d.y = -10;
            d.x = Math.random() * width;
          }
          ctx.fillStyle = `rgba(255, 243, 238, ${d.alpha})`;
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.len, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Subtle lightning pulse on thunderstorms
      if (isStorm) {
        if (Math.random() < 0.0045 && lightningFlash <= 0.02) {
          lightningFlash = 0.24;
        }
        if (lightningFlash > 0.005) {
          ctx.fillStyle = `rgba(255, 224, 214, ${lightningFlash})`;
          ctx.fillRect(0, 0, width, height);
          lightningFlash *= 0.86;
        }
      }

      if (!prefersReduced) {
        rafId = requestAnimationFrame(render);
      }
    };

    render();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [weatherCode, isDay, intensity]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  );
};
