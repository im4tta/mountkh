import { useEffect } from 'react';
import { Download, Share2, X, Loader2 } from 'lucide-react';

const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);

/** Progress while recording/encoding, then a preview with Save and Share. */
export default function GifSheet({ gif, fileName, title, onCancel, onClose, t }) {
  useEffect(() => () => { if (gif?.url) URL.revokeObjectURL(gif.url); }, [gif?.url]);
  if (!gif) return null;

  if (gif.phase === 'recording' || gif.phase === 'encoding') {
    const pct = Math.round((gif.n / gif.total) * 100);
    return (
      <div className="pointer-events-auto absolute bottom-[calc(6rem+env(safe-area-inset-bottom))] left-1/2 z-30 w-[min(92vw,360px)] -translate-x-1/2 rounded-2xl border border-white/15 bg-black/65 p-3 backdrop-blur-md animate-pop-in" role="status">
        <div className="flex items-center gap-2 text-[13px] font-bold">
          {gif.phase === 'recording' ? <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#ff5a4d]" /> : <Loader2 className="h-4 w-4 animate-spin" />}
          <span className="flex-1">{gif.phase === 'recording' ? t('gifRecording') : t('gifEncoding')}</span>
          <span className="tabular-nums text-white/70">{pct}%</span>
          {gif.phase === 'recording' && <button onClick={onCancel} className="min-h-9 rounded-full border border-white/20 px-3 text-[12px]">{t('gifCancel')}</button>}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[#7ea6ff] transition-[width] duration-150" style={{ width: `${pct}%` }} /></div>
      </div>
    );
  }

  if (gif.phase === 'error') {
    return (
      <div className="pointer-events-auto absolute bottom-[calc(6rem+env(safe-area-inset-bottom))] left-1/2 z-30 -translate-x-1/2 rounded-xl border border-white/20 bg-black/70 px-4 py-2 text-[13px]" role="alert">
        {t('gifFail')} <button onClick={onClose} className="ml-2 font-bold text-[#7ea6ff]">OK</button>
      </div>
    );
  }

  const file = () => new File([gif.blob], fileName, { type: 'image/gif' });
  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [file()] });

  return (
    <div className="pointer-events-auto absolute inset-0 z-40 grid place-items-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-[440px] rounded-2xl border border-white/15 bg-[#10172e] p-3 animate-pop-in" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('gifReady')}>
        <div className="flex items-center justify-between px-1 pb-2">
          <div className="min-w-0">
            <div className="text-[13px] font-bold">{t('gifReady')}</div>
            <div className="text-[11px] text-white/55">{fmtSize(gif.size)} · {t('gifHint')}</div>
          </div>
          <button onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10" aria-label={t('close')}><X className="h-4 w-4" /></button>
        </div>
        <img src={gif.url} alt={title} className="mx-auto max-h-[56dvh] w-auto max-w-full rounded-xl" />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a href={gif.url} download={fileName} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/20 text-[14px] font-bold"><Download className="h-4 w-4" />{t('gifSave')}</a>
          <button
            onClick={() => navigator.share({ files: [file()], title }).catch(() => {})}
            disabled={!canShare}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#7ea6ff] text-[14px] font-bold text-[#0a1230] disabled:opacity-40"
          ><Share2 className="h-4 w-4" />{t('gifShare')}</button>
        </div>
      </div>
    </div>
  );
}
