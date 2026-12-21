/**
 * Os canais da lista, do mais rápido para o mais lento: a vitrine (poucos canais,
 * em localStorage), a lista inteira guardada no aparelho e, por fim, o provedor.
 */
import { fetchChannels } from './api';
import { getCachedChannels, getCachedHead, putCachedChannels, putCachedHead } from './channelCache';
import { montarHead } from './headSelection';
import { gravarHeadLocal, lerHeadLocal } from './headStore';
import { prepararAoVivo } from './provedor/catalogoCliente';
import { lerLista } from './provedor/fonte';
import { registrarCanais } from './provedor/guia';
import type { Channel, UserSource } from './types';

/** A leitura que pinta a Home. */
export async function loadHead(s: UserSource): Promise<Channel[]> {
  const stamp = s.body_hash || '';
  if (!stamp) return [];
  // Lista M3U: os endereços dos canais precisam estar à mão antes de a tela oferecer um.
  if (s.kind === 'm3u') await prepararAoVivo(s.source_id);
  return lerHeadLocal(s.source_id, stamp) ?? await getCachedHead(s.source_id, stamp) ?? [];
}

/** A lista inteira. `doProvedor` ignora o que está guardado. Falha de rede lança. */
export async function loadChannels(s: UserSource, doProvedor = false): Promise<Channel[]> {
  if (s.kind === 'm3u') await prepararAoVivo(s.source_id);
  let canais = !doProvedor && s.body_hash ? await getCachedChannels(s.source_id, s.body_hash) : null;
  let stamp = s.body_hash || '';
  if (!canais?.length) {
    canais = await fetchChannels(s.source_id);
    stamp = lerLista()?.carimbo || ''; // `fetchChannels` grava o carimbo do que veio
    if (stamp && canais.length) void putCachedChannels(s.source_id, stamp, canais);
  }
  if (stamp && canais.length) {
    const vitrine = montarHead(canais, s.source_id);
    gravarHeadLocal(s.source_id, stamp, vitrine);
    void putCachedHead(s.source_id, stamp, vitrine);
  }
  registrarCanais(canais);
  return canais;
}
