/**
 * Programação, pedida por canal. Só entra aqui canal que está na tela.
 * Canais que dividem o mesmo código de guia dividem também o pedido.
 */
import type { Channel, Programme } from '../types';
import { programasM3u } from './catalogoCliente';
import { lerLista } from './fonte';
import { comLimite, pedirJson } from './rede';
import { lerGuia, urlApi } from './xtream';

const VALE_MS = 30 * 60_000;
const VAZIO_VALE_MS = 5 * 60_000;
const MAXIMO = 400;

interface Entrada { em: number; progs: Programme[] }
const guardado = new Map<string, Entrada>();
const voando = new Map<string, Promise<Programme[]>>();
const codigo = new Map<string, string>();
const limite = comLimite(4);

export function registrarCanais(canais: Channel[]): void {
  for (const c of canais) if (c.epg_id) codigo.set(c.tvg_id, c.epg_id);
}
export function esquecerGuia(): void { guardado.clear(); codigo.clear(); }

const doCanal = (progs: Programme[], canal: string) => progs.map((p) => (p.channel_id === canal ? p : { ...p, channel_id: canal }));

async function tudo(canal: string): Promise<Programme[]> {
  const chave = codigo.get(canal);
  // Sem código o provedor não tem guia: não gasta um pedido para ouvir "vazio".
  if (!chave) return [];
  const g = guardado.get(chave);
  if (g && Date.now() - g.em < (g.progs.length ? VALE_MS : VAZIO_VALE_MS)) return g.progs;
  let p = voando.get(chave);
  if (!p) {
    p = limite(async () => {
      const l = lerLista();
      if (!l) return [];
      if (l.tipo === 'm3u') {
        const progs = await programasM3u(l, chave);
        guardado.set(chave, { em: Date.now(), progs });
        return progs;
      }
      const r = await pedirJson(urlApi(l, 'get_short_epg', { stream_id: canal, limit: '40' }), { prazoMs: 12_000 })
        // Um tropeço da rede não apaga a programação que já se tinha.
        .catch((e: unknown) => { if (g?.progs.length) return null; throw e; });
      if (r === null) return g!.progs;
      const progs = lerGuia(r, canal);
      guardado.delete(chave);
      guardado.set(chave, { em: Date.now(), progs });
      if (guardado.size > MAXIMO) guardado.delete(guardado.keys().next().value!);
      return progs;
    }).finally(() => voando.delete(chave));
    voando.set(chave, p);
  }
  return p;
}

export async function guiaDoCanal(canal: string, inicio: number, fim: number): Promise<Programme[]> {
  const progs = await tudo(canal);
  return doCanal(progs.filter((p) => p.stop_epoch > inicio && p.start_epoch < fim), canal);
}

/** Vários canais, entregando aos poucos: a tela preenche enquanto o resto chega. */
export async function guiaDeVarios(
  canais: string[], inicio: number, fim: number, aoChegar?: (m: Map<string, Programme[]>) => void,
): Promise<Map<string, Programme[]>> {
  const out = new Map<string, Programme[]>();
  await Promise.all([...new Set(canais)].map(async (c) => {
    const p = await guiaDoCanal(c, inicio, fim).catch(() => [] as Programme[]);
    out.set(c, p);
    aoChegar?.(new Map([[c, p]]));
  }));
  return out;
}

/** Busca só no que já foi carregado: pedir 3.400 guias travaria a TV e o painel. */
export function buscarNoGuia(serve: (titulo: string) => boolean, inicio: number, fim: number): Programme[] {
  const canalDe = new Map<string, string>();
  for (const [canal, cod] of codigo) if (!canalDe.has(cod)) canalDe.set(cod, canal);
  const out: Programme[] = [];
  for (const [cod, g] of guardado) {
    const canal = canalDe.get(cod);
    if (canal) out.push(...doCanal(g.progs.filter((p) => p.stop_epoch > inicio && p.start_epoch < fim && serve(p.title)), canal));
  }
  return out.sort((a, b) => a.start_epoch - b.start_epoch);
}
