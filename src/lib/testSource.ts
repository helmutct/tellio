/** Lê um arquivo-fonte do app SEM os comentários, para testes que afirmam sobre
 *  o código.
 *
 * ⚠️ POR QUE FILTRAR COMENTÁRIOS: o comentário que EXPLICA uma regra cita
 * exatamente os mesmos nomes que a busca procura. Sem o filtro, um teste
 * continua verde mesmo com o código real deletado — porque encontra a prosa que
 * fala dele. Este repositório já pagou por essa armadilha em vários arquivos.
 *
 * Nasceu duplicado em CINCO testes (`focusGrouping`, `railScroll`,
 * `railFocusStability`, `rowScroll`, `previewQuality`) — cada cópia com uma
 * lista de prefixos ligeiramente diferente, que é como um helper de teste
 * silenciosamente deixa de proteger o que promete.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Raiz de `src/`, derivada deste arquivo (que vive em `src/lib/`). */
const SRC = join(import.meta.dirname, '..');

/** `arquivo` é relativo a `src/` — ex.: `'screens/PlayerScreen.tsx'`. */
export function corpo(arquivo: string): string {
  return readFileSync(join(SRC, arquivo), 'utf8')
    .split('\n')
    .filter((l) => {
      const t = l.trim();
      // `{/*` cobre o comentário JSX, que os outros prefixos não pegam.
      return !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*') && !t.startsWith('{/*');
    })
    .join('\n');
}
