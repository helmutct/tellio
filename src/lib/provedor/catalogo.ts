/**
 * O índice de filmes e séries: categorias, busca, fileiras e "tenho isto?".
 * Roda dentro do worker (`catalogo.worker.ts`) para nunca travar a tela.
 * Episódios não entram: são mais de cem mil e só interessam ao abrir a série.
 */
import { isAdult } from '../adult';
import type { VodCategory, VodContent, VodItem, VodVersion } from '../types';
import { chaveDaObra, dobrar, rotuloDaVersao } from './titulos';
import type { ItemCru } from './xtream';

export interface Parte { cats: VodCategory[]; itens: ItemCru[] }
export interface Dados { movie: Parte; series: Parte }
export interface Fileira { chave: string; titulo: string; tipo: VodContent; itens: VodItem[] }
export interface Procurado { titulos: string[]; ano: string | null; tipo: VodContent }

interface Obra { chave: string; copias: ItemCru[] }
interface Indice { parte: Parte; obraDe: Map<string, Obra>; porChave: Map<string, Obra[]>; texto: string[]; adultas: Set<string> }

const POR_FILEIRA = 24;
const MAX_BUSCA = 60;
const arquivoDaCapa = (u: string | null) => (u ?? '').split('/').pop() ?? '';

/**
 * Junta cópias da mesma obra. O nome sozinho não basta: "A MÚMIA" de 1999 e a
 * de 2017 têm o mesmo nome e a lista não traz o ano. Sem uma marca de versão
 * (LEG, 4K…) que explique a repetição, capas diferentes são obras diferentes.
 */
function agrupar(itens: ItemCru[], tipo: VodContent): { obraDe: Map<string, Obra>; porChave: Map<string, Obra[]> } {
  const obraDe = new Map<string, Obra>(), porChave = new Map<string, Obra[]>();
  const ordem = tipo === 'series' ? itens : [...itens].sort((a, b) => Number(!!rotuloDaVersao(a.nome)) - Number(!!rotuloDaVersao(b.nome)));
  for (const it of ordem) {
    const chave = chaveDaObra(it.nome) || `#${it.id}`;
    const obras = porChave.get(chave) ?? [];
    let obra: Obra | undefined;
    if (tipo === 'movie') {
      obra = obras.find((o) => arquivoDaCapa(o.copias[0].capa) === arquivoDaCapa(it.capa))
        ?? (rotuloDaVersao(it.nome) ? obras[0] : undefined);
    }
    if (obra) obra.copias.push(it);
    else { obra = { chave, copias: [it] }; obras.push(obra); porChave.set(chave, obras); }
    obraDe.set(it.id, obra);
  }
  return { obraDe, porChave };
}

export class Catalogo {
  private ix: Record<VodContent, Indice>;

  constructor(dados: Dados) {
    const monta = (tipo: VodContent): Indice => {
      const parte = dados[tipo];
      return {
        parte, ...agrupar(parte.itens, tipo), texto: parte.itens.map((i) => dobrar(i.nome)),
        adultas: new Set(parte.cats.filter((c) => isAdult(c.name)).map((c) => c.category_id)),
      };
    };
    this.ix = { movie: monta('movie'), series: monta('series') };
  }

  private ehAdulto(x: Indice, i: ItemCru): boolean { return i.adulto || x.adultas.has(i.cat); }

  private item(tipo: VodContent, i: ItemCru): VodItem {
    const x = this.ix[tipo];
    const copias = tipo === 'movie' ? x.obraDe.get(i.id)?.copias ?? [i] : [i];
    const versao = (c: ItemCru): VodVersion => ({ play_id: c.id, ext: c.ext, label: rotuloDaVersao(c.nome) });
    return {
      id: i.id, name: i.nome, icon: i.capa, category_id: i.cat || null, ext: i.ext, kind: tipo,
      added: i.em || null, is_adult: this.ehAdulto(x, i) || undefined, year: i.ano, rating: i.nota || null,
      versions: copias.length > 1 ? [versao(i), ...copias.filter((c) => c.id !== i.id).map(versao)] : [],
    };
  }

  /** Um cartão por obra, na ordem recebida. */
  private cartoes(tipo: VodContent, itens: Iterable<ItemCru>, teto = Infinity): VodItem[] {
    const vistas = new Set<Obra>(), out: VodItem[] = [];
    for (const i of itens) {
      const o = this.ix[tipo].obraDe.get(i.id)!;
      if (vistas.has(o)) continue;
      vistas.add(o);
      out.push(this.item(tipo, i));
      if (out.length >= teto) break;
    }
    return out;
  }

  contagem(): Record<VodContent, number> {
    return { movie: this.ix.movie.parte.itens.length, series: this.ix.series.parte.itens.length };
  }

  categorias(tipo: VodContent, adulto = false): VodCategory[] {
    const x = this.ix[tipo];
    const usadas = new Set(x.parte.itens.map((i) => i.cat));
    return x.parte.cats.filter((c) => usadas.has(c.category_id) && (adulto || !x.adultas.has(c.category_id)));
  }

  daCategoria(tipo: VodContent, cat: string | null): VodItem[] {
    const itens = this.ix[tipo].parte.itens;
    return this.cartoes(tipo, cat ? itens.filter((i) => i.cat === cat) : itens, cat ? Infinity : 500);
  }

  /** Fica o que casa com a maior parte do que foi escrito; palavra de 1 ou 2 letras só vale inteira. */
  buscar(tipo: VodContent, q: string, adulto = false): VodItem[] {
    const x = this.ix[tipo], palavras = dobrar(q).split(' ').filter(Boolean);
    if (!palavras.length) return [];
    let melhor = 0;
    const achados: Array<{ i: ItemCru; p: number; t: string }> = [];
    x.parte.itens.forEach((i, k) => {
      if (!adulto && this.ehAdulto(x, i)) return;
      const t = x.texto[k];
      let p = 0;
      for (const w of palavras) if (w.length > 2 ? t.includes(w) : ` ${t} `.includes(` ${w} `)) p += w.length;
      if (p > 0 && p >= melhor) { melhor = p; achados.push({ i, p, t }); }
    });
    const inteira = palavras.join(' ');
    const nota = (t: string) => (t === inteira ? 0 : t.startsWith(inteira) ? 1 : ` ${t}`.includes(` ${inteira}`) ? 2 : 3);
    const bons = achados.filter((a) => a.p === melhor)
      .sort((a, b) => nota(a.t) - nota(b.t) || a.t.length - b.t.length || b.i.em - a.i.em);
    return this.cartoes(tipo, bons.map((a) => a.i), MAX_BUSCA);
  }

  fileiras(so: VodContent | null, adulto = false): Fileira[] {
    const out: Fileira[] = [];
    const por = (tipo: VodContent) => {
      const x = this.ix[tipo];
      return x.parte.itens.filter((i) => adulto || !this.ehAdulto(x, i)).sort((a, b) => b.em - a.em);
    };
    const tipos: VodContent[] = so ? [so] : ['movie', 'series'];
    const novos = new Map(tipos.map((t) => [t, por(t)]));
    const junta = (chave: string, titulo: string, tipo: VodContent, itens: ItemCru[]) => {
      const c = this.cartoes(tipo, itens, POR_FILEIRA);
      if (c.length >= 4) out.push({ chave, titulo, tipo, itens: c });
    };
    // Lista sem data (M3U) não tem "adicionados recentemente": a ordem é só a do arquivo.
    for (const t of tipos) if (this.ix[t].parte.itens.some((i) => i.em > 0)) junta('recent', '', t, novos.get(t)!);
    // Acima de 9,5 a nota do provedor costuma vir de um voto só.
    for (const t of tipos) junta('top_rated', '', t, novos.get(t)!.filter((i) => i.nota >= 7.5 && i.nota <= 9.5));
    const cats = (t: VodContent) => this.categorias(t, adulto).map((c) => () =>
      junta(`cat:${t}:${c.category_id}`, c.name.trim(), t, novos.get(t)!.filter((i) => i.cat === c.category_id)));
    const filas = tipos.map(cats);
    for (let k = 0; k < Math.max(...filas.map((f) => f.length), 0) && out.length < 18; k++) for (const f of filas) f[k]?.();
    return out;
  }

  /** Dos títulos que o TMDB cita, quais existem na lista. Nome inteiro igual; na dúvida, fora. */
  possuidos(procurados: Procurado[]): Array<VodItem | null> {
    return procurados.map((p) => {
      const x = this.ix[p.tipo];
      for (const t of p.titulos) {
        const nome = dobrar(t);
        if (!nome) continue;
        const semAno = x.porChave.get(`${nome}|`) ?? [];
        const comAno = p.ano ? x.porChave.get(`${nome}|${p.ano}`) ?? [] : [];
        for (const o of [...comAno, ...semAno]) {
          const i = o.copias[0];
          if (p.ano && i.ano && Math.abs(Number(i.ano) - Number(p.ano)) > 1) continue;
          if (this.ehAdulto(x, i)) continue;
          return this.item(p.tipo, i);
        }
      }
      return null;
    });
  }
}
