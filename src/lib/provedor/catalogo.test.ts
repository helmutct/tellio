/**
 * A abertura do catálogo foi acelerada (`agrupar`, `dobrar`, `foldText`), e o
 * resultado tem de ser o MESMO. As referências abaixo são cópias literais das
 * versões anteriores, comparadas sobre milhares de nomes sorteados no estilo das
 * listas IPTV: acento, etiqueta de versão, ano, capa repetida.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { foldText } from '../text';
import { agrupar, Catalogo } from './catalogo';
import { chaveDaObra, dobrar, rotuloDaVersao } from './titulos';
import type { ItemCru } from './xtream';

// ── referências: as versões de antes ───────────────────────────────────────
const foldAntes = (s: string) => (s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const dobrarAntes = (s: string) => foldAntes(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const capaAntes = (u: string | null) => (u ?? '').split('/').pop() ?? '';
function agruparAntes(itens: ItemCru[], tipo: 'movie' | 'series') {
  const obraDe = new Map<string, { chave: string; copias: ItemCru[] }>(), porChave = new Map<string, Array<{ chave: string; copias: ItemCru[] }>>();
  const ordem = tipo === 'series' ? itens : [...itens].sort((a, b) => Number(!!rotuloDaVersao(a.nome)) - Number(!!rotuloDaVersao(b.nome)));
  for (const it of ordem) {
    const chave = chaveDaObra(it.nome) || `#${it.id}`;
    const obras = porChave.get(chave) ?? [];
    let obra: { chave: string; copias: ItemCru[] } | undefined;
    if (tipo === 'movie') {
      obra = obras.find((o) => capaAntes(o.copias[0].capa) === capaAntes(it.capa)) ?? (rotuloDaVersao(it.nome) ? obras[0] : undefined);
    }
    if (obra) obra.copias.push(it);
    else { obra = { chave, copias: [it] }; obras.push(obra); porChave.set(chave, obras); }
    obraDe.set(it.id, obra);
  }
  return { obraDe, porChave };
}

// ── sorteio determinístico ──────────────────────────────────────────────────
let semente = 7;
const sorte = () => ((semente = (semente * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const um = <T,>(xs: T[]) => xs[Math.floor(sorte() * xs.length)];
const NOMES = ['A Múmia', 'A MUMIA', 'Cazé TV', 'São Paulo', 'O Poço', 'Ação Total', 'Matrix', 'matrix', 'The Office', 'Él', 'Pokémon', 'Ïle', 'K-9', '1917', 'Toy Story', 'Crème brûlée', 'Æon', 'ﬁlme', 'Straße', 'İstanbul'];
const ETIQUETAS = ['', '', '', ' LEG', ' [L]', ' 4K', ' DUB', ' FHD', ' (2017)', ' 1999', ' - HD', ' | DUAL', ' S01E02', ' H265', '.mkv'];
function sortear(n: number): ItemCru[] {
  return Array.from({ length: n }, (_, i) => ({
    id: String(i), nome: um(NOMES) + um(ETIQUETAS) + um(['', '', ' ' + um(ETIQUETAS).trim()]),
    capa: sorte() < 0.1 ? null : `https://img.example/p/${Math.floor(sorte() * 40)}.jpg`,
    cat: String(Math.floor(sorte() * 6)), ext: 'mp4', em: Math.floor(sorte() * 1e6), ano: null, nota: Math.round(sorte() * 100) / 10, adulto: sorte() < 0.05,
  }) as unknown as ItemCru);
}
const retrato = (g: { obraDe: Map<string, { chave: string; copias: ItemCru[] }>; porChave: Map<string, Array<{ chave: string; copias: ItemCru[] }>> }) => ({
  obraDe: [...g.obraDe].map(([id, o]) => [id, o.chave, o.copias.map((c) => c.id)]),
  porChave: [...g.porChave].map(([k, os]) => [k, os.map((o) => o.copias.map((c) => c.id))]),
});

describe('a abertura do catálogo, mais rápida, dá o mesmo resultado', () => {
  it('foldText e dobrar: iguais aos de antes, com e sem acento', () => {
    const extras = ['', 'ABC', 'àéîõü', 'Ǆ', 'ß', 'ﬀ', '\u212A', '\u0130', 'x\u0301y', '¼ ½', '  --  ', 'tab\there', 'é'.normalize('NFD')];
    for (const s of [...NOMES, ...ETIQUETAS, ...extras, ...sortear(500).map((i) => i.nome)]) {
      assert.equal(foldText(s), foldAntes(s), `foldText(${JSON.stringify(s)})`);
      assert.equal(dobrar(s), dobrarAntes(s), `dobrar(${JSON.stringify(s)})`);
    }
    assert.equal(foldText(undefined as unknown as string), '');
  });

  it('agrupar: as mesmas obras, com as cópias na mesma ordem', () => {
    for (const n of [0, 1, 50, 3000]) {
      const itens = sortear(n);
      for (const tipo of ['movie', 'series'] as const) {
        assert.deepEqual(retrato(agrupar(itens, tipo)), retrato(agruparAntes(itens, tipo)), `${tipo} com ${n} itens`);
      }
    }
  });

  it('fileiras: as mesmas de antes, item a item', () => {
    const cats = Array.from({ length: 6 }, (_, i) => ({ category_id: String(i), name: i === 5 ? 'XXX ADULTOS' : ` CAT ${i} ` }));
    const c = new Catalogo({ movie: { cats, itens: sortear(2000) }, series: { cats, itens: sortear(300) } } as never);
    for (const so of [null, 'movie', 'series'] as const) {
      for (const adulto of [false, true]) assert.deepEqual(c.fileiras(so, adulto), fileirasAntes(c, so, adulto), `${so} adulto=${adulto}`);
    }
  });
});

// ── referência: `Catalogo.fileiras` de antes, literal (os privados por `any`) ──
function fileirasAntes(cat: any, so: 'movie' | 'series' | null, adulto = false) {
  type T = 'movie' | 'series';
  const out: Array<{ chave: string; titulo: string; tipo: T; itens: unknown[] }> = [];
  const por = (tipo: T) => {
    const x = cat.ix[tipo];
    return (x.parte.itens as ItemCru[]).filter((i) => adulto || !cat.ehAdulto(x, i)).sort((a, b) => b.em - a.em);
  };
  const tipos: T[] = so ? [so] : ['movie', 'series'];
  const novos = new Map(tipos.map((t) => [t, por(t)]));
  const junta = (chave: string, titulo: string, tipo: T, itens: ItemCru[]) => {
    const c = cat.cartoes(tipo, itens, 24);
    if (c.length >= 4) out.push({ chave, titulo, tipo, itens: c });
  };
  for (const t of tipos) if ((cat.ix[t].parte.itens as ItemCru[]).some((i) => i.em > 0)) junta('recent', '', t, novos.get(t)!);
  for (const t of tipos) junta('top_rated', '', t, novos.get(t)!.filter((i) => i.nota >= 7.5 && i.nota <= 9.5));
  const cats = (t: T) => (cat.categorias(t, adulto) as Array<{ category_id: string; name: string }>).map((c) => () =>
    junta(`cat:${t}:${c.category_id}`, c.name.trim(), t, novos.get(t)!.filter((i) => i.cat === c.category_id)));
  const filas = tipos.map(cats);
  for (let k = 0; k < Math.max(...filas.map((f) => f.length), 0) && out.length < 18; k++) for (const f of filas) f[k]?.();
  return out;
}
