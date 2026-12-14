import { useEffect, useMemo, useRef, useState } from 'react';
import { m } from 'motion/react';
import { Menu, SquarePen, ArrowUp, Footprints, LocateFixed, Sun, Plane, Loader2, Info } from 'lucide-react';
import PeakImage from './PeakImage';
import MountainGlyph from './MountainGlyph';
import { elevationOf, formatDistance } from '../lib/utils';
import { provinceLabel, formatNumber } from '../lib/provinces';

const fill = (str, vars) => str.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

const COLLAGE = [
  { x: '4%', y: '30%', w: '44%', r: -8, idx: 1 },
  { x: '52%', y: '2%', w: '40%', r: 7, idx: 0 },
  { x: '50%', y: '56%', w: '38%', r: -6, idx: 2 },
];
const BUBBLES = [
  { x: '35%', y: '0%', idx: 3 }, { x: '40%', y: '62%', idx: 4 }, { x: '84%', y: '50%', idx: 5 }, { x: '12%', y: '78%', idx: 6 },
];

function Collage({ peaks, lang, onSelect }) {
  if (peaks.length < 7) return null;
  return (
    <div className="relative mx-auto mt-6 aspect-[1/0.95] w-full max-w-[24rem]">
      {COLLAGE.map((c, i) => {
        const p = peaks[c.idx];
        return (
          <m.button
            key={p.id} onClick={() => onSelect(p)}
            initial={{ opacity: 0, y: 18, rotate: c.r }} animate={{ opacity: 1, y: 0, rotate: c.r }} transition={{ delay: 0.1 + i * 0.08, type: 'spring', stiffness: 220, damping: 22 }}
            className="absolute aspect-[1/0.78] overflow-hidden rounded-[26px] text-left shadow-[0_18px_36px_rgba(12,12,13,0.2)]"
            style={{ left: c.x, top: c.y, width: c.w }}
          >
            <PeakImage mountain={p} z={15} cols={3} scale={1.05} />
            <span className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
            <span className="absolute bottom-3 left-3.5 right-3 text-white">
              <span className="block truncate text-[16px] font-semibold leading-tight">{p._name.replace(/^Ph[nŭ]*[uŭoô]m\s+/i, '')}</span>
              <span className="block truncate text-[11px] opacity-85">{provinceLabel(p.province, lang)} · {formatNumber(elevationOf(p), lang)} m</span>
            </span>
          </m.button>
        );
      })}
      {BUBBLES.map((b, i) => {
        const p = peaks[b.idx];
        return (
          <m.span
            key={p.id} aria-hidden="true"
            initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.35 + i * 0.07, type: 'spring', stiffness: 260, damping: 20 }}
            className="absolute h-[13%] overflow-hidden rounded-full shadow-[0_8px_18px_rgba(12,12,13,0.2)] ring-[3px] ring-[var(--card)]"
            style={{ left: b.x, top: b.y, aspectRatio: '1' }}
          >
            <PeakImage mountain={p} z={16} cols={2} scale={1.2} />
          </m.span>
        );
      })}
    </div>
  );
}

function PeakChips({ peaks, onSelect, lang }) {
  return (
    <div className="hide-scrollbar -mx-5 mt-3 flex gap-2.5 overflow-x-auto px-5 pb-1">
      {peaks.map((p) => (
        <button key={p.id} onClick={() => onSelect(p)} className="w-[8.5rem] shrink-0 overflow-hidden rounded-[22px] bg-[var(--card)] text-left shadow-[var(--shadow-soft)] ring-1 ring-[var(--rule)]">
          <span className="relative block h-24"><PeakImage mountain={p} z={15} cols={2} scale={1.2} /></span>
          <span className="block px-3 py-2">
            <span className="block truncate text-[13px] font-semibold">{p._name}</span>
            <span className="block truncate text-[11px] tabular-nums text-[var(--muted)]">
              {elevationOf(p) ? `${formatNumber(elevationOf(p), lang)} m` : '—'}{p._dist != null ? ` · ${formatDistance(p._dist)}` : ` · ${provinceLabel(p.province, lang)}`}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Chat-style guide over MountKH's own data. Messages live in App so they survive tab switches. */
export default function GuideView({ messages, busy, onAsk, onNew, onMenu, mountains, byId, onSelect, onStartHike, onSummit, lang, t }) {
  const [q, setQ] = useState('');
  const endRef = useRef(null);
  const collagePeaks = useMemo(() => mountains.filter((x) => (elevationOf(x) || 0) > 0 && !/^ISL/.test(x.fcode || ''))
    .sort((a, b) => elevationOf(b) - elevationOf(a)).filter((_, i) => i % 5 === 0).slice(0, 7), [mountains]);

  useEffect(() => { if (messages.length || busy) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, busy]);

  const send = (text) => { const v = (text ?? q).trim(); if (v && !busy) { onAsk(v); setQ(''); } };
  const firstAt = messages[0]?.at;
  const timeFmt = (ms) => new Date(ms).toLocaleTimeString(lang === 'km' ? 'km-KH' : 'en-US', { hour: 'numeric', minute: '2-digit' });

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-center gap-3 px-5 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center">
          <span className="orb relative z-10 h-12 w-12 ring-[3px] ring-[var(--card)]" aria-hidden="true" />
          <button onClick={onMenu} className="-ml-2 grid h-12 w-12 place-items-center rounded-full bg-[var(--paper-2)] pl-1.5" aria-label={t('openMenu')}><Menu className="h-5 w-5" /></button>
        </div>
        <h1 className="min-w-0 flex-1 truncate text-[19px] font-semibold">{t('guideTitle')}</h1>
        <button onClick={onNew} disabled={!messages.length} className="flex h-12 items-center gap-2 rounded-full bg-[var(--paper-2)] px-4 text-[15px] font-medium disabled:opacity-50">
          {t('guideNew')}<SquarePen className="h-5 w-5" />
        </button>
      </header>

      <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-5 pb-4">
        <div className="mx-auto max-w-[36rem]">
          <Collage peaks={collagePeaks} lang={lang} onSelect={onSelect} />

          {!messages.length && (
            <div className="mt-2 text-center">
              <p className="text-[17px] font-semibold">{t('guideHello')}</p>
              <p className="mx-auto mt-2 flex max-w-[22rem] items-start justify-center gap-1.5 text-[12px] leading-relaxed text-[var(--muted)]"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('guideNote')}</p>
            </div>
          )}

          {firstAt && <p className="mb-3 mt-1 text-center text-[13px] text-[var(--muted)]">{timeFmt(firstAt)}</p>}

          <div className="space-y-3" aria-live="polite">
            {messages.map((msg) => msg.role === 'user' ? (
              <m.div key={msg.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: 'easeOut' }} className="ml-auto w-fit max-w-[85%] rounded-[24px] bg-[#0c0c0d] px-5 py-3.5 text-[16px] leading-snug text-white dark:bg-[var(--paper-2)] dark:text-[var(--ink)]">
                {msg.text}
              </m.div>
            ) : (
              <m.div key={msg.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }} className="max-w-full">
                <div className="w-fit max-w-[92%] rounded-[24px] bg-[var(--paper-2)] px-5 py-3.5 text-[16px] leading-snug">
                  {fill(t(msg.key), { ...msg.vars, province: provinceLabel(msg.vars?.province, lang), elev: msg.vars?.elev ? formatNumber(msg.vars.elev, lang) : '' })}
                </div>
                {msg.peakIds?.length > 0 && <PeakChips peaks={msg.peakIds.map((id) => byId.get(String(id))).filter(Boolean).map((p, i) => ({ ...p, _dist: msg.dists?.[i] ?? null }))} onSelect={onSelect} lang={lang} />}
                {msg.peakId && byId.get(String(msg.peakId)) && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button onClick={() => onSelect(byId.get(String(msg.peakId)))} className="flex h-10 items-center gap-1.5 rounded-full bg-[#0c0c0d] px-4 text-[14px] font-semibold text-white dark:bg-white dark:text-[#0c0c0d]">{t('gPlan')}</button>
                    <button onClick={() => onStartHike(byId.get(String(msg.peakId)))} className="flex h-10 items-center gap-1.5 rounded-full bg-[var(--rust)] px-4 text-[14px] font-semibold text-white"><Footprints className="h-4 w-4" />{t('gStart')}</button>
                    <button onClick={() => onSummit(byId.get(String(msg.peakId)))} className="flex h-10 items-center gap-1.5 rounded-full bg-[var(--paper-2)] px-4 text-[14px] font-semibold"><MountainGlyph name="mountain" className="h-4 w-4" />{t('gSummit')}</button>
                  </div>
                )}
                {msg.key === 'gUnknown' && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {['qNear', 'qWeekend', 'qHighest'].map((k) => <button key={k} onClick={() => send(t(k))} className="h-10 rounded-full bg-[var(--card)] px-4 text-[14px] font-medium ring-1 ring-[var(--rule)]">{t(k)}</button>)}
                  </div>
                )}
              </m.div>
            ))}
            {busy && <div className="flex w-fit items-center gap-2 rounded-[24px] bg-[var(--paper-2)] px-5 py-3.5 text-[15px] text-[var(--muted)]"><Loader2 className="h-4 w-4 animate-spin" />{t('guideThinking')}</div>}
          </div>
          <div ref={endRef} />
        </div>
      </div>

      <div className="shrink-0 px-5 pb-2 pt-1">
        <div className="mx-auto max-w-[36rem]">
          {!messages.length && (
            <div className="hide-scrollbar -mx-5 mb-2 flex gap-1.5 overflow-x-auto px-5">
              {[[Footprints, 'qPlan'], [LocateFixed, 'qNear'], [Sun, 'qWeekend'], [Plane, 'qHighest']].map(([Icon, key]) => (
                <button key={key} onClick={() => send(t(key))} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--card)] px-3 text-[13px] font-medium shadow-[0_2px_8px_rgba(12,12,13,0.07)] ring-1 ring-[var(--rule)]"><Icon className="h-4 w-4" />{t(key)}</button>
              ))}
            </div>
          )}
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="ai-ring">
            <div className="ai-inner flex items-center gap-2 py-1.5 pl-2.5 pr-1.5">
              <span className="orb h-9 w-9 shrink-0" aria-hidden="true" />
              <span className="h-6 w-px bg-[var(--rule-strong)]" aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="send" placeholder={t('askPlaceholder')} aria-label={t('askPlaceholder')} className="h-11 min-w-0 flex-1 bg-transparent px-1 text-[16px] outline-none placeholder:text-[var(--muted)]" />
              <button type="submit" disabled={busy || !q.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-[#0c0c0d] text-white transition-transform active:scale-95 disabled:opacity-40 dark:bg-white dark:text-[#0c0c0d]" aria-label={t('guideSend')}><ArrowUp className="h-5 w-5" /></button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
