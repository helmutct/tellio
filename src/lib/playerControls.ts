/** O cursor da barra de controles do player — por IDENTIDADE, não por posição.
 *
 * O DEFEITO QUE ISTO CONSERTA
 * ===========================
 * A barra é montada por `useMemo` e **6 dos 8 botões são condicionais**:
 * `live` entra quando o usuário pausa, `startover` quando o EPG chega (assíncrono,
 * sem qualquer ação do usuário), `tracks` quando as faixas do stream aparecem.
 *
 * O cursor era um ÍNDICE (`focusIdx`). A guarda existente só evitava estourar o
 * fim da lista — não o DESLOCAMENTO. Medido nas quatro transições reais:
 *
 *     usuário pausa       → idx 2..6 apontam para outro botão
 *     EPG chega           → idx 0..5 apontam para outro botão
 *     volta ao vivo       → idx 2..7 apontam para outro botão
 *     faixas aparecem     → idx 5 aponta para outro botão
 *
 * ⚠️ O PIOR CASO É SILENCIOSO E DESTRUTIVO. Com o cursor em `play` (idx 0) e o
 * EPG chegando sozinho, `startover` é inserido à frente — e o idx 0 passa a ser
 * `startover`. O usuário aperta OK esperando pausar e **reinicia o programa do
 * começo**. Nada no app avisa, e a transição não foi provocada por ele.
 *
 * A CORREÇÃO é guardar a `CtrlKey`. Um botão que continua existindo mantém o
 * foco onde quer que ele tenha ido parar na lista.
 *
 * ⚠️ E O FALLBACK NUNCA É POSICIONAL. Quando a chave focada realmente some
 * (`live` ao voltar para o ao vivo), cair no "vizinho de índice" reintroduz o
 * mesmo problema pela porta dos fundos. O fallback é sempre `play`: existe em
 * TODOS os estados (é o único junto de `aspect`), é reversível, e é o que o
 * usuário mais provavelmente quer.
 */

export type CtrlKey =
  | 'rewind' | 'play' | 'forward' | 'restart' | 'tracks' | 'aspect'
  | 'startover' | 'live' | 'channels' | 'prev' | 'favorite' | 'next' | 'before';

/** `null` = estado PRIMÁRIO (scrubber do VOD / só assistindo no ao vivo). */
export type Cursor = CtrlKey | null;

/** Ações que NÃO podem receber o foco por acidente — perdem a posição do vídeo. */
const DESTRUTIVAS: readonly CtrlKey[] = ['startover', 'restart'];

/** Onde o foco pousa quando não há uma escolha melhor. Existe em todo estado. */
const PADRAO: CtrlKey = 'play';

/**
 * O botão de repouso da lista atual — `play` quando existe, senão o 1º
 * não-destrutivo.
 *
 * ⚠️ SE TODA A LISTA FOR DESTRUTIVA, devolve `null` (volta ao primário) em vez
 * do primeiro item. Escrevi `?? keys[0]` na primeira versão e o teste da
 * invariante pegou: aquele fallback contradizia a única regra que este módulo
 * existe para garantir. Este estado não ocorre hoje (`play` e `aspect` estão em
 * TODOS os ramos do `useMemo`), mas a função é pública e a garantia precisa
 * valer sem depender de um invariante de outro arquivo.
 */
export function defaultKey(keys: readonly CtrlKey[]): Cursor {
  if (keys.includes(PADRAO)) return PADRAO;
  return keys.find((k) => !DESTRUTIVAS.includes(k)) ?? null;
}

/** `▼` a partir do primário: entra na barra. */
export function enterBar(keys: readonly CtrlKey[]): Cursor {
  return defaultKey(keys);
}

/**
 * A barra mudou de conteúdo — para onde vai o foco?
 *
 * ⚠️ A REGRA CENTRAL: se a chave focada ainda existe, ela NÃO SE MOVE, esteja em
 * que posição estiver. Só quando ela some é que o cursor cai — e cai em `play`,
 * nunca no vizinho posicional e nunca numa ação destrutiva.
 */
export function reconcileFocus(cursor: Cursor, keys: readonly CtrlKey[]): Cursor {
  if (cursor === null) return null;             // o primário não é afetado
  if (keys.includes(cursor)) return cursor;     // sobreviveu — fica onde está
  if (!keys.length) return null;                // barra vazia — volta ao primário
  return defaultKey(keys);
}

/**
 * `◀` / `▶` dentro da barra.
 *
 * ⚠️ PARA NAS PONTAS, não circula. O plano prende isto por um teste dirigido na
 * TV: *segurar `▶` e confirmar que o cursor anda um passo por vez e PARA na
 * última posição*. Circular tornaria essa medição impossível de interpretar — e
 * numa TV, com auto-repeat rápido, passar do fim para o começo é desorientador.
 */
export function moveFocus(cursor: Cursor, keys: readonly CtrlKey[], delta: -1 | 1): Cursor {
  if (cursor === null || !keys.length) return cursor;
  const i = keys.indexOf(cursor);
  if (i < 0) return defaultKey(keys);
  const next = i + delta;
  if (next < 0 || next >= keys.length) return cursor;  // para na ponta
  return keys[next];
}
