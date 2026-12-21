/**
 * A identidade visual do Tellio: cor e símbolo, num lugar só.
 *
 * `build-icons.mjs` monta TODAS as imagens a partir daqui (ícones Android,
 * banner da Android TV, ícones da web, imagens da loja), e `src/ui/Mark.tsx`
 * desenha o mesmo símbolo dentro do app. Mudar a marca é mudar este arquivo e
 * o `Mark.tsx`, e rodar `npm run build:icons`.
 *
 * O SÍMBOLO: uma tela com "play" na frente de outras duas, empilhadas. A tela
 * diz TV; a pilha diz catálogo grande, que é o que o app faz melhor (séries em
 * listas de 150 mil itens, onde outros players travam). Uma TV com antena e
 * "play" foi descartada: é o ícone mais repetido da categoria.
 *
 * ⚠️ A pilha é feita de barras SÓLIDAS com opacidade (0.35 e 0.6), não de
 * contornos. Contorno de 28px some a 48px de ícone; barra cheia continua lendo.
 *
 * A COR: violeta (#8B5CF6), e não laranja, porque texto branco num botão
 * violeta escuro (#7C3AED) passa de 5:1 de contraste, e num laranja fica
 * abaixo de 4:1. A TV é vista de longe: contraste vale mais que gosto.
 */

/**
 * O símbolo, no espaço 512×512 centrado em (250, 256), que é onde
 * `build-icons.mjs` espera o glifo antes de escalá-lo.
 */
const GLYPH = `
  <g transform="translate(-6 -2)">
    <rect x="150" y="104" width="232" height="60" rx="30" fill="#ffffff" opacity="0.35"/>
    <rect x="118" y="138" width="296" height="60" rx="30" fill="#ffffff" opacity="0.6"/>
    <rect x="84" y="176" width="344" height="236" rx="60" fill="#ffffff"/>
    <path d="M226 246 L226 346 L310 296 Z" fill="#7C3AED" stroke="#7C3AED" stroke-width="22" stroke-linejoin="round"/>
  </g>`;

/** Os três pontos do gradiente diagonal: violet-400 / 500 / 700. */
const RAMP = ['#A78BFA', '#8B5CF6', '#6D28D9'];

/** A cor sólida, onde não cabe gradiente (tema do PWA, fundo adaptativo). */
const SOLID = '#8B5CF6';

/** O nome, em duas partes: "Tell" em peso médio e "io" em negrito. */
export const WORDMARK = ['Tell', 'io'];

export function identity() {
  return { ramp: RAMP, solid: SOLID, subtitle: '', glyph: GLYPH };
}

/** As paradas do gradiente, para colar dentro de um <linearGradient>. */
export function gradientStops() {
  const [a, b, c] = RAMP;
  return `<stop offset="0" stop-color="${a}"/><stop offset="0.5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/>`;
}
