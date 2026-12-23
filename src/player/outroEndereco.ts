/**
 * Um endereço falhou: tentar o próximo da cadeia?
 *
 * Canal ao vivo: sim. Os outros endereços são o mesmo canal.
 *
 * Filme ou episódio: só antes de tocar. Os outros endereços de um filme são
 * OUTRAS VERSÕES (outro idioma, outra qualidade), e a troca recomeçava do ponto
 * em que a pessoa abriu o filme, não de onde ela estava. No meio do filme quem
 * resolve é a reconexão do player nativo (`Religar.kt`). Se nem ela der conta, a
 * tela de erro oferece tentar de novo, no mesmo ponto.
 */
export function tentarOutroEndereco(a: {
  aoVivo: boolean;
  jaTocou: boolean;
  indice: number;
  total: number;
  trocando: boolean;
}): boolean {
  if (a.trocando || a.indice >= a.total - 1) return false;
  return a.aoVivo || !a.jaTocou;
}
