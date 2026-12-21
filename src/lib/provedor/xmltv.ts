/**
 * O guia XMLTV que a lista M3U anuncia (`url-tvg`). Funções puras, sem rede.
 *
 * O arquivo pode ter dezenas de megabytes e a TV é fraca: nada de montar a
 * árvore do XML. Uma varredura só, guardando apenas os canais da lista e a
 * janela de horário que a tela mostra.
 */
import type { Programme } from '../types';
import { dobrar } from './titulos';

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function desescapar(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
      if (e[0] !== '#') return ENTIDADES[e.toLowerCase()];
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return ''; }
    })
    .trim();
}

const attr = (cabeca: string, nome: string) =>
  new RegExp(`\\b${nome}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(cabeca)?.slice(1).find((x) => x !== undefined) ?? '';
const filho = (corpo: string, tag: string) => {
  const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(corpo);
  return m ? desescapar(m[1]) : '';
};

/** "20261221150000 +0100" → segundos. Sem fuso, vale UTC. */
export function horaXmltv(v: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-])?(\d{2})?:?(\d{2})?/.exec(v.trim());
  if (!m) return null;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) / 1000;
  const desvio = m[7] ? (m[7] === '-' ? -1 : 1) * ((+(m[8] ?? 0)) * 3600 + (+(m[9] ?? 0)) * 60) : 0;
  return utc - desvio;
}

export interface CanalProcurado { epg: string | null; nome: string }

/**
 * Programação dos canais pedidos, entre `de` e `ate`.
 * O canal casa pelo código (`tvg-id` = `channel id`) ou, sem código, pelo nome
 * exibido no guia. Devolve programas por código de guia.
 */
export function lerXmltv(texto: string, canais: CanalProcurado[], de: number, ate: number): Map<string, Programme[]> {
  const porCodigo = new Set(canais.map((c) => c.epg).filter((x): x is string => !!x));
  const semCodigo = new Map(canais.filter((c) => !c.epg).map((c) => [dobrar(c.nome), c.nome]));
  // Sem código, o canal ganha como código o id que o guia dá ao nome dele.
  const apelido = new Map<string, string>();
  if (semCodigo.size) {
    for (const m of texto.matchAll(/<channel\b([^>]*)>([\s\S]*?)<\/channel>/g)) {
      const id = desescapar(attr(m[1], 'id'));
      if (!id || porCodigo.has(id)) continue;
      for (const d of m[2].matchAll(/<display-name\b[^>]*>([\s\S]*?)<\/display-name>/g)) {
        const nome = semCodigo.get(dobrar(desescapar(d[1])));
        if (nome) { apelido.set(id, `nome:${dobrar(nome)}`); break; }
      }
    }
  }
  const out = new Map<string, Programme[]>();
  for (const m of texto.matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/g)) {
    const id = desescapar(attr(m[1], 'channel'));
    const chave = porCodigo.has(id) ? id : apelido.get(id);
    if (!chave) continue;
    const ini = horaXmltv(attr(m[1], 'start')), fim = horaXmltv(attr(m[1], 'stop'));
    if (ini === null || fim === null || fim <= ini || fim <= de || ini >= ate) continue;
    const titulo = filho(m[2], 'title');
    if (!titulo) continue;
    const lista = out.get(chave) ?? [];
    lista.push({ channel_id: chave, start_epoch: ini, stop_epoch: fim, title: titulo, description: filho(m[2], 'desc') || null, category: filho(m[2], 'category') || null });
    out.set(chave, lista);
  }
  for (const l of out.values()) l.sort((a, b) => a.start_epoch - b.start_epoch);
  return out;
}

/** O código de guia de um canal da lista M3U: o `tvg-id`, ou o nome quando não há. */
export const codigoDeGuia = (c: CanalProcurado) => c.epg || `nome:${dobrar(c.nome)}`;
