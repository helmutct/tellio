/**
 * Pôster do TMDB no tamanho em que ele aparece, não no que o provedor mandou.
 *
 * Muitos provedores apontam o pôster para `image.tmdb.org/t/p/w600_and_h900_bestv2`
 * (600×900). Na TV o card ocupa 240×360 pixels físicos: o 600×900 tem 6× mais
 * pixels do que a tela usa. Medido na TV Xiaomi (2026-12-21): decodificar um
 * deles leva ~49 ms num núcleo, e cada card que entra na fileira pede um. Com
 * ~170 pôsteres na Home, a memória decodificada passava de 60 megapixels.
 *
 * O TMDB serve qualquer imagem em qualquer tamanho da tabela dele, então trocar
 * o segmento do tamanho é seguro. Endereço de outro servidor fica como veio.
 */
const TMDB = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)([^/]+)(\/.+)$/i;

/** Larguras que o TMDB oferece para pôster. */
const LARGURAS = [92, 154, 185, 342, 500, 780] as const;

function larguraDe(segmento: string): number {
  const w = /^w(\d+)/i.exec(segmento);
  return w ? Number(w[1]) : Infinity; // `original` e formatos sem largura
}

/** O menor tamanho do TMDB com ao menos `largura` pixels — nunca maior que o pedido original. */
export function posterNoTamanho(url: string, largura: number): string {
  const m = TMDB.exec(url);
  if (!m) return url;
  const alvo = LARGURAS.find((w) => w >= largura) ?? LARGURAS[LARGURAS.length - 1];
  if (larguraDe(m[2]) <= alvo) return url;
  return `${m[1]}w${alvo}${m[3]}`;
}
