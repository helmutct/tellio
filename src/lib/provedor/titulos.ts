/**
 * Limpeza de títulos de lista IPTV e agrupamento das cópias da mesma obra
 * ("2067", "2067 LEG", "2067 4K") num cartão só, com versões para escolher.
 */
import { foldText, SO_ASCII } from '../text';

const RUIDO = /\b(4k|uhd|fhd|hd|sd|2160p?|1080p?|720p?|480p?|h\.?265|hevc|h\.?264|x265|x264|264|265|hdtv|hdrip|web-?rip|hdcam|hd-?ts|cam-?rip|dvdscr|xvid|divx|remux|aac|ac-?3|dts|hq|hdr|10bit|web-?dl|blu-?ray|bdrip|dvdrip|dual|dublado|legendado|leg|dub|ptbr|pt-br)\b/gi;
const ANO = /\b(19\d{2}|20\d{2})\b/g;

const ROTULOS: Record<string, string> = {
  leg: 'leg', legendado: 'leg', dub: 'dub', dublado: 'dub', dual: 'dual',
  '4k': '4K', uhd: '4K', '2160p': '4K', fhd: 'Full HD', '1080p': 'Full HD', hd: 'HD', '720p': 'HD', sd: 'SD',
};

const semEspacos = (s: string) => s.replace(/\s{2,}/g, ' ').replace(/^[\s\-|:]+|[\s\-|:]+$/g, '');

/** Título e ano para procurar no TMDB. Um título que É um ano ("1917") fica inteiro. */
export function limparTitulo(cru: string): { titulo: string; ano: string | null } {
  const base = semEspacos(cru
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?!\d{4}\))[^)]*\)/g, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\bS\d{1,2}\s?E\d{1,3}\b/gi, ' ')
    .replace(/[._]+/g, ' ')
    .replace(RUIDO, ' '));
  const anos = base.match(ANO);
  const ano = anos ? anos[anos.length - 1] : null;
  const semAno = ano ? semEspacos(base.slice(0, base.lastIndexOf(ano)) + base.slice(base.lastIndexOf(ano) + 4)) : base;
  return semAno ? { titulo: semAno, ano } : { titulo: base, ano: null };
}

/** Comparação sem acento, caixa nem pontuação. */
export function dobrar(s: string): string {
  const f = foldText(s);
  // Em ASCII já dobrado, letra ou número é só a-z0-9: a mesma conta sem Unicode.
  return (SO_ASCII.test(f) ? f.replace(/[^a-z0-9]+/g, ' ') : f.replace(/[^\p{L}\p{N}]+/gu, ' ')).trim();
}

/** Chave de agrupamento. Guarda o ano: refilmagens não podem se fundir. */
export function chaveDaObra(nome: string): string {
  const { titulo, ano } = limparTitulo(nome);
  const t = dobrar(titulo);
  return t ? `${t}|${ano ?? ''}` : '';
}

/** O que distingue a cópia: 'leg', 'dub', 'dual', '4K'… ou '' quando nada distingue. */
export function rotuloDaVersao(nome: string): string {
  const achados = (nome.match(RUIDO) ?? []).map((t) => ROTULOS[t.toLowerCase()]).filter(Boolean);
  if (/\[\s*L\s*\]/i.test(nome)) achados.push('leg');
  return [...new Set(achados)].join(' · ');
}

/** 0 a 1, por bigramas. Serve para recusar resultado errado do TMDB. */
export function semelhanca(a: string, b: string): number {
  const x = dobrar(a), y = dobrar(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const conta = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i++) { const g = x.slice(i, i + 2); conta.set(g, (conta.get(g) ?? 0) + 1); }
  let iguais = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const g = y.slice(i, i + 2); const n = conta.get(g) ?? 0;
    if (n > 0) { conta.set(g, n - 1); iguais++; }
  }
  return (2 * iguais) / (x.length + y.length - 2);
}
