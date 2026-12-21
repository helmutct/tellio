/**
 * O trailer, pelo player do YouTube. Na Samsung o app não tem origem http e o
 * YouTube recusa tocar; lá o botão nem aparece (`temTrailer`).
 */
import { useRef } from 'react';
import { color } from './tokens';
import { KEY, segurando, useRemoteKey } from '../lib/remote';
import { getLocale, useT } from '../lib/i18n';

export const temTrailer = (): boolean => /^https?:$/.test(window.location.protocol);

export function TrailerOverlay({ youtubeKey, hint }: { youtubeKey: string; hint: string }) {
  const t = useT();
  const ref = useRef<HTMLIFrameElement>(null);
  const tocando = useRef(true);
  useRemoteKey((code) => {
    if (segurando.ms > 0) return;
    const querTocar = code === KEY.PLAY ? true : code === KEY.PAUSE ? false
      : code === KEY.ENTER || code === KEY.PLAYPAUSE ? !tocando.current : null;
    if (querTocar === null) return;
    tocando.current = querTocar;
    ref.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: querTocar ? 'playVideo' : 'pauseVideo', args: [] }), 'https://www.youtube-nocookie.com');
  });
  // `hl` sets the YouTube player UI + caption-preference language to the app
  // locale; the trailer KEY is already picked in the user's language on the backend.
  const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeKey)}?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}&hl=${getLocale()}`;
  return (
    <div style={overlay}>
      <iframe
        ref={ref}
        src={src}
        title={t('title.trailer')}
        tabIndex={-1}
        allow="autoplay; encrypted-media; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        style={frame}
      />
      <div style={hintStyle}>{hint}</div>
    </div>
  );
}

const overlay: React.CSSProperties = {
  position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: '#000', zIndex: 60,
};
const frame: React.CSSProperties = {
  position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 0,
};
const hintStyle: React.CSSProperties = {
  position: 'absolute', top: 28, right: 40,
  fontSize: 20, fontWeight: 600, color: '#fff',
  background: 'rgba(0,0,0,0.55)', borderRadius: 999, padding: '8px 20px',
  border: `1px solid ${color.border}`,
};
