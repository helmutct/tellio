/**
 * A linha de informações de um título — a mesma ordem e o mesmo desenho em toda
 * tela (destaque da Home, faixa de Filmes/Séries, ficha, guia ao vivo, player):
 *
 *   [16]  2025 · 1h 36m · ★ 6.4 · Terror, Mistério
 *
 * - A CLASSIFICAÇÃO VEM PRIMEIRO, como selo colorido: é a informação que a pessoa
 *   (e quem cuida de criança) procura de relance, e a regra brasileira manda que
 *   ela fique junto do título na tela de seleção.
 * - Cada fato separado por um ponto discreto. Antes, só um espaço separava, e
 *   "97m 12" se lia como uma coisa só.
 * - Os fatos em branco; os gêneros, que são a parte menos importante, em cinza e
 *   separados por vírgula, para não se confundirem com os fatos. Cortam com "…"
 *   em vez de quebrar a linha e empurrar o resto da tela.
 * - A nota com a estrela em dourado, o número em branco.
 *
 * Cinza dos gêneros = `color.textSec` (7,8:1). `textMuted` só nos pontos, que são
 * decoração (ver a política de contraste em tokens.ts).
 */
import type { CSSProperties, ReactNode } from 'react';
import { ClassificacaoEtaria } from './ClassificacaoEtaria';
import { color, font } from './tokens';

export function FatosDoTitulo({ classificacao, ano, duracao, nota, votos, generos, fonte, style }: {
  classificacao?: string | null;
  ano?: string | number | null;
  /** Já formatada: "1h 36m" (filme) ou "2 temporadas" (série). */
  duracao?: string | null;
  /** Nota de 0 a 10 (TMDB). */
  nota?: number | null;
  /** Quantos votaram, já curto ("12k"): diz o peso da nota. */
  votos?: string | null;
  generos?: string[] | null;
  /** O tamanho do texto da linha (px ou `clamp()`); o selo acompanha. */
  fonte: number | string;
  style?: CSSProperties;
}) {
  const fatos: ReactNode[] = [];
  if (ano) fatos.push(<span key="ano">{ano}</span>);
  if (duracao) fatos.push(<span key="dur">{duracao}</span>);
  if (nota) {
    fatos.push(
      <span key="nota">
        <span style={{ color: color.warn }}>★</span> {nota.toFixed(1)}
        {votos ? <span style={{ color: color.textSec }}> ({votos})</span> : null}
      </span>,
    );
  }
  const g = (generos ?? []).filter(Boolean).slice(0, 3);
  if (!classificacao && !fatos.length && !g.length) return null;
  return (
    <div style={{ ...linha, fontSize: fonte, ...style }}>
      {classificacao ? <ClassificacaoEtaria rotulo={classificacao} style={{ marginRight: fatos.length || g.length ? '0.6em' : 0 }} /> : null}
      {fatos.map((f, i) => <span key={i} style={fato}>{i > 0 ? <Ponto /> : null}{f}</span>)}
      {g.length ? <span style={generosEstilo}>{fatos.length ? <Ponto /> : null}{g.join(', ')}</span> : null}
    </div>
  );
}

function Ponto() {
  return <span aria-hidden style={ponto}>·</span>;
}

const linha: CSSProperties = {
  // Uma linha só, cortada no fim: num celular estreito os gêneros somem com "…"
  // antes de qualquer fato sair da tela.
  display: 'flex', alignItems: 'center', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden',
  color: color.text, fontWeight: font.wMed, lineHeight: 1.6,
};
const fato: CSSProperties = { flexShrink: 0 };
const ponto: CSSProperties = { color: color.textMuted, margin: '0 0.4em', fontWeight: font.wBold };
const generosEstilo: CSSProperties = { color: color.textSec, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' };
