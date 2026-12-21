/** Monta o `PlayerScreen` SOZINHO, para medir geometria e toque no navegador.
 *
 * ⚠️ POR QUE ISTO PRECISOU EXISTIR: o `?mock=1` instala o AVPlay falso, mas o
 * app real ainda passa pelo gate de login antes de chegar ao player — então não
 * havia como abrir a tela de reprodução no desktop para medir nada. Este
 * repositório já registra que iterar em layout às cegas termina em "uma completa
 * bagunça"; medir exige montar a tela.
 *
 * Só existe em DEV (`import.meta.env.DEV` no `main.tsx`) e não entra em nenhum
 * bundle de produção.
 */
import { useEffect, useState } from 'react';

import { PlayerScreen } from '../screens/PlayerScreen';
import type { Channel } from '../lib/types';

/** Um `TvPlayer` inerte — o harness mede o CHROME da tela, não a reprodução. */
function stubPlayer() {
  return {
    play: async () => {}, pause: () => {}, resume: () => {}, stop: () => {},
    seek: () => {}, setRect: () => {}, destroy: () => {},
    tracks: () => ({ audio: [{ index: 0, label: 'Português' }, { index: 1, label: 'English' }], text: [{ index: 0, label: 'Legendas PT' }] }),
    selectAudio: () => {}, selectText: () => {},
  } as never;
}

const canais: Channel[] = Array.from({ length: 40 }, (_, i) => ({
  id: `c${i}`, name: `Canal ${i + 1}`, url: '', group: 'Geral', logo: null,
} as unknown as Channel));

export function PlayerHarness() {
  const [pos, setPos] = useState(65_000);
  const p = new URLSearchParams(location.search);
  const isLive = p.get('live') === '1';

  useEffect(() => {
    const id = setInterval(() => setPos((v) => v + 1000), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <PlayerScreen
      player={stubPlayer()}
      title={isLive ? 'Canal 7 HD' : 'Um Filme Qualquer'}
      isLive={isLive}
      nowNext={isLive ? { now: { title: 'Jornal da Noite', start_epoch: 0, stop_epoch: 0 } as never } : {}}
      status={{ phase: 'playing' } as never}
      position={pos}
      duration={isLive ? 0 : 5_400_000}
      onExit={() => { /* harness */ }}
      onRetry={() => { /* harness */ }}
      onChannelStep={() => { /* harness */ }}
      t={(k) => k.split('.').pop() ?? k}
      isFavorite={false}
      onToggleFavorite={() => { /* harness */ }}
      onPrevChannel={() => { /* harness */ }}
      channels={isLive ? canais : undefined}
      onTuneChannel={() => { /* harness */ }}
      liveChannel={isLive ? ({ ...canais[6], tv_archive: 1 } as unknown as Channel) : null}
      onStartOver={() => { /* harness */ }}
    />
  );
}
