/** "1h 37m", "45m": a duração de um filme ou episódio, igual em toda tela. */
export function duracaoCurta(minutos?: number | null): string | null {
  if (!minutos || minutos <= 0) return null;
  const h = Math.floor(minutos / 60), m = Math.round(minutos % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}
