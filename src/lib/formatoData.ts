/**
 * Data e hora formatadas com UM formatador por formato, guardado.
 *
 * `toLocaleTimeString(locale, opções)` monta um `Intl.DateTimeFormat` novo a
 * cada chamada, e montar um é caro: medido na TV Xiaomi (2026-12-21), a guia
 * formata a hora de cada programa e cada troca de categoria na aba TV passava
 * ~50 ms só nisso. O `App` também formatava a data de vencimento da lista a cada
 * render. Com o formatador guardado, o resultado é o mesmo e o custo some.
 *
 * O idioma padrão do aparelho (`undefined`) não muda com o app aberto, então
 * guardar por formato é seguro; quem passa o idioma do app passa a chave junto.
 */
const guardados = new Map<string, Intl.DateTimeFormat>();

export function formatarData(epochSec: number, idioma: string | undefined, opcoes: Intl.DateTimeFormatOptions): string {
  const chave = `${idioma ?? ''}|${JSON.stringify(opcoes)}`;
  let f = guardados.get(chave);
  if (!f) { f = new Intl.DateTimeFormat(idioma, opcoes); guardados.set(chave, f); }
  return f.format(new Date(epochSec * 1000));
}

const HORA: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

/** HH:MM no idioma do aparelho — o mesmo que `toLocaleTimeString([], { hour, minute })`. */
export const horaCurta = (epochSec: number): string => formatarData(epochSec, undefined, HORA);
