import { Bookmark } from 'lucide-react';
import Register from './Register';
import { formatNumber } from '../lib/provinces';

/** Bookmark tab: the peaks the user saved. */
export default function SavedView({ mountains, favorites, onToggleFav, onSelect, lang, t }) {
  const saved = mountains.filter((m) => favorites.includes(String(m.id)));
  return (
    <div className="skin-trail flex h-full flex-col">
      <header className="shrink-0 px-5 pb-3 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <h1 className="text-[1.9rem] font-bold leading-tight tracking-[-0.02em]">{t('savedTitle')}</h1>
        <p className="mt-1 text-[14px] text-[var(--muted)]">{t('savedSub')} · {formatNumber(saved.length, lang)}</p>
      </header>
      {saved.length === 0 ? (
        <div className="mx-5 mt-4 rounded-[28px] border border-dashed border-[var(--rule-strong)] p-8 text-center">
          <Bookmark className="mx-auto h-7 w-7 text-[var(--muted)]" />
          <p className="mt-3 text-[16px] font-semibold">{t('savedEmpty')}</p>
          <p className="mt-1 text-[13px] text-[var(--muted)]">{t('savedEmptySub')}</p>
        </div>
      ) : (
        <div className="mx-auto flex min-h-0 w-full max-w-[980px] flex-1 flex-col px-3 sm:px-8">
          <Register mountains={saved} favorites={favorites} onToggleFav={onToggleFav} onSelect={onSelect} lang={lang} t={t} skin="trail" title={t('savedSub')} />
        </div>
      )}
    </div>
  );
}
