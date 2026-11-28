import { useEffect, useRef, useState } from 'react';

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const easeOutExpo = (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));

/** Smoothly tweens a number toward `target` (ease-out). Retargets mid-flight without jumping. */
export function useCountUp(target, duration = 0.9) {
  const [value, setValue] = useState(reduced() ? target : 0);
  const from = useRef(reduced() ? target : 0);

  useEffect(() => {
    if (!Number.isFinite(target)) return undefined;
    if (reduced()) { from.current = target; setValue(target); return undefined; }
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / (duration * 1000));
      const v = origin + (target - origin) * easeOutExpo(p);
      from.current = v;
      setValue(v);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);

  return value;
}
