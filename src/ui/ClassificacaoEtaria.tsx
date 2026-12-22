/**
 * O selo da classificação etária: quadrado de cantos arredondados, borda branca,
 * número branco em negrito, na cor da faixa — o desenho do símbolo oficial da
 * ClassInd (ver lib/classificacao.ts). A borda branca é exigida em VOD/IPTV (guia,
 * L.4) e é o que faz o "18" preto aparecer sobre o fundo escuro do app.
 *
 * O número fica branco também no amarelo (12) e no laranja (14), como no símbolo
 * oficial que a pessoa já reconhece — e por isso leva uma sombra leve, que dá
 * leitura a 3 metros sem mudar a cor do quadrado (que o guia proíbe).
 * Sem idade conhecida, fica neutro: só o contorno.
 *
 * Medido em `em`: acompanha o tamanho do texto da linha em que está, na TV e no
 * celular (onde a fonte é um `clamp()`).
 */
import type { CSSProperties } from 'react';
import { regionForLocale } from '../lib/i18n';
import { lerClassificacao } from '../lib/classificacao';

export function ClassificacaoEtaria({ rotulo, pais, style }: {
  rotulo: string | null | undefined;
  /** O país do rótulo (ver `age_rating_country`); sem ele, o do app. */
  pais?: string | null;
  style?: CSSProperties;
}) {
  const c = lerClassificacao(rotulo, pais || regionForLocale());
  if (!c) return null;
  return (
    <span
      data-classificacao={c.idade ?? ''}
      style={{
        ...selo,
        background: c.cor ?? 'transparent',
        borderColor: c.cor ? '#fff' : 'rgba(255,255,255,0.6)',
        ...style,
      }}
    >
      {c.rotulo}
    </span>
  );
}

const selo: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
  flexShrink: 0, whiteSpace: 'nowrap',
  fontSize: '0.9em', fontWeight: 800, lineHeight: 1, letterSpacing: '-0.02em', color: '#fff',
  textShadow: '0 0 0.12em rgba(0,0,0,0.45)',
  height: '1.6em', minWidth: '1.6em', padding: '0 0.3em',
  borderRadius: '0.25em', borderWidth: '0.1em', borderStyle: 'solid',
};
