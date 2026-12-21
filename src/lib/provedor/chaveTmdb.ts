/** O formato da chave do TMDB. Sem dependências: a página do celular também usa. */
export const PAGINA_DA_CHAVE = 'https://www.themoviedb.org/settings/api';

/** Acha a chave no que foi colado, mesmo com "Bearer", aspas, rótulo ou quebra de linha.
 *  Servem as duas que o TMDB mostra: o token de leitura e a chave curta de 32 caracteres. */
export function acharChave(colado: string): string | null {
  const token = /eyJ[\w-]+\.[\w-]+\.[\w-]+/;
  // Sem lookbehind: o Safari anterior ao 16.4 recusa a página inteira por causa dele.
  return token.exec(colado)?.[0] ?? token.exec(colado.replace(/[\r\n]+/g, ''))?.[0]
    ?? /(?:^|[^0-9a-z])([0-9a-f]{32})(?![0-9a-z])/i.exec(colado)?.[1] ?? null;
}
