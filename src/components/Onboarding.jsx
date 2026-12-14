import { useMemo } from 'react';
import { m } from 'motion/react';
import { Mountain } from 'lucide-react';
import PeakImage from './PeakImage';
import { elevationOf } from '../lib/utils';
import { formatNumber } from '../lib/provinces';

// Orbit positions (centre of each photo, % of the square stage), traced from the reference layout.
const BLOBS = [
  { x: 23, y: 15, w: 15, h: 19, r: -12 },
  { x: 9, y: 40, w: 17, h: 22, r: 10 },
  { x: 66, y: 12, w: 16, h: 21, r: -14 },
  { x: 91, y: 48, w: 17, h: 22, r: 12 },
  { x: 20, y: 81, w: 15, h: 19, r: -10 },
  { x: 67, y: 89, w: 15, h: 20, r: 8 },
];
const DOTS = [
  { x: 41, y: 6 }, { x: 86, y: 24 }, { x: 7, y: 63 }, { x: 85, y: 72 }, { x: 43, y: 91 },
];

/** First-launch welcome: real satellite views of Cambodia's peaks orbiting the highest one. */
export default function Onboarding({ mountains, onDone, lang, onToggleLang, t }) {
  const picks = useMemo(() => {
    const top = mountains.filter((x) => (elevationOf(x) || 0) > 0 && !/^ISL/.test(x.fcode || ''))
      .sort((a, b) => elevationOf(b) - elevationOf(a));
    // spread across the list so neighbouring summits don't repeat the same view
    const spread = Array.from({ length: 12 }, (_, i) => top[Math.min(top.length - 1, i * 7)]).filter(Boolean);
    // Bokor has clear satellite imagery; the very highest summits are often under cloud
    const bokor = top.find((x) => String(x.id) === '1831736');
    return bokor ? [bokor, ...spread.filter((x) => x !== bokor).slice(0, 11)] : spread;
  }, [mountains]);
  if (picks.length < 12) return null;
  const [hero, ...rest] = picks;

  return (
    <m.div
      className="fixed inset-0 z-[1500] flex flex-col overflow-y-auto bg-[var(--card)] px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]"
      initial={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}
      role="dialog" aria-modal="true" aria-labelledby="onb-title"
    >
      <div className="flex justify-end">
        <button onClick={onToggleLang} className="round-btn !h-11 !w-11 text-[12px] font-bold" aria-label={t('langLabel')}>{lang === 'km' ? 'EN' : 'KM'}</button>
      </div>

      <div className="relative mx-auto mt-1 aspect-square w-full max-w-[min(26rem,48dvh)] flex-none">
        <div className="absolute inset-[13%] rounded-full bg-[var(--paper)]" />
        <div className="absolute inset-[24%] rounded-full bg-[var(--card)] shadow-[0_0_0_1px_var(--rule)]" />

        {BLOBS.map((b, i) => (
          <m.div
            key={rest[i].id}
            className="absolute"
            style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, translate: '-50% -50%' }}
            initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.15 + i * 0.07, type: 'spring', stiffness: 260, damping: 22 }}
          >
            <div className="orbit-item blob blob-photo relative h-full w-full" style={{ '--r': `${b.r}deg`, '--d': `${-i * 0.9}s` }}>
              <PeakImage mountain={rest[i]} z={15} cols={2} scale={1.3} eager />
            </div>
          </m.div>
        ))}

        {DOTS.map((d, i) => (
          <m.div
            key={rest[6 + i].id}
            className="absolute aspect-square w-[12%]"
            style={{ left: `${d.x}%`, top: `${d.y}%`, translate: '-50% -50%' }}
            initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.3 + i * 0.08, type: 'spring', stiffness: 260, damping: 22 }}
          >
            <div className="orbit-item blob-photo relative h-full w-full overflow-hidden rounded-full" style={{ '--d': `${-i * 1.3}s` }}>
              <PeakImage mountain={rest[6 + i]} z={16} cols={2} scale={1.2} eager />
            </div>
          </m.div>
        ))}

        <m.div
          className="absolute left-1/2 top-1/2 h-[40%] w-[31%]"
          style={{ translate: '-50% -50%' }}
          initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 20 }}
        >
          <div className="blob blob-photo relative h-full w-full" style={{ borderRadius: '50% / 40%' }}>
            <PeakImage mountain={hero} z={15} cols={3} scale={1.15} eager />
          </div>
          <span className="absolute -bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#0c0c0d] px-3 py-1.5 text-[12px] font-semibold text-white shadow-lg ring-2 ring-white">
            <Mountain className="h-3.5 w-3.5" />{formatNumber(mountains.length, lang)} {t('onbPeaks')}
          </span>
        </m.div>
      </div>

      <div className="mx-auto mt-auto w-full max-w-[26rem] pt-5 text-center">
        <h1 id="onb-title" className="text-balance text-[2rem] font-bold leading-[1.15] tracking-[-0.02em]">{t('onbTitle')}</h1>
        <p className="mx-auto mt-3 max-w-[21rem] text-pretty text-[15px] leading-relaxed text-[var(--muted)]">{t('onbSub')}</p>
        <button onClick={onDone} className="mx-auto mt-6 flex h-14 w-full max-w-[21rem] items-center justify-center rounded-full bg-[#0c0c0d] text-[16px] font-semibold text-white shadow-[0_14px_30px_rgba(12,12,13,0.25)] transition-transform active:scale-[0.97] dark:bg-white dark:text-[#0c0c0d]">
          {t('onbCta')}
        </button>
      </div>
    </m.div>
  );
}
