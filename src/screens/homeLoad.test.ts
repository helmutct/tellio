/**
 * A Home carregava DUAS VEZES, e regredia no meio.
 *
 * O RELATO
 * ========
 * *"carrega algo primeiro rapidamente, depois mostra placeholders, depois parece
 * que fica carregando aos poucos e dando erro ao invés de carregar de uma
 * maneira intuitiva"*.
 *
 * Cada frase corresponde a um passo desta sequência, medida no código:
 *
 *   t0  `hasVod` ainda é false (deriva de `activeSource`, assíncrono)
 *       → `useState(!hasVod)` nascia TRUE. `contentReady` true por um instante,
 *         a página revela conteúdo antes de saber se há catálogo
 *                                              ← "carrega algo rapidamente"
 *   t1  `activeSource` chega, `hasVod` vira true
 *       → `setRailsDone(false)` REGRIDE        ← "mostra placeholders"
 *       → busca 1
 *   t2  `refreshContentPrefs` resolve e chama `setAdultBrowse` (contentPrefs.ts),
 *       que reescreve `showAdult` — uma dep do efeito
 *       → REGRIDE de novo, busca 2, resultado da 1 no lixo
 *                                              ← "carregando aos poucos"
 *
 * ⚠️ E CADA REGRESSÃO CUSTA ~4.400px. `contentReady` gate a seção de filmes:
 * ao cair, as 12 fileiras reais (medidas: 493px cada) voltam a ser 3 esqueletos.
 * A página encolhe e cresce de novo, duas vezes.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from '../lib/testSource';

const HOME = 'screens/DiscoverScreen.tsx';

describe('a Home carrega uma vez só', () => {

  it('`railsDone` não nasce true', () => {
    // No 1º render `hasVod` é false porque deriva de `activeSource`, assíncrono.
    // `useState(!hasVod)` nascia TRUE e a página revelava antes de saber.
    const src = corpo(HOME);
    assert.ok(
      /const \[railsDone, setRailsDone\] = useState\(false\);/.test(src),
      '`railsDone` volta a nascer de `!hasVod`, que é true no 1º render — a '
        + 'página revela conteúdo e regride para esqueletos',
    );
  });

  it('`railsDone` nunca regride', () => {
    // ⚠️ A INVARIANTE. Uma regressão troca as 12 fileiras de filmes pelos 3
    // esqueletos: a página encolhe ~4.400px e cresce de novo.
    const src = corpo(HOME);
    assert.ok(
      !/setRailsDone\(false\)/.test(src),
      '`railsDone` regride — `contentReady` cai junto e a seção de filmes volta '
        + 'a ser esqueleto no meio da carga',
    );
    assert.ok(
      !/setRailsDone\(!hasVod\)/.test(src),
      '`setRailsDone(!hasVod)` volta a regredir quando hasVod é false',
    );
  });
});

describe('o que NÃO pode quebrar', () => {
  it('uma fonte sem VOD ainda fica pronta', () => {
    // ⚠️ O RISCO DE `useState(false)`: sem catálogo ninguém chamaria
    // `setRailsDone(true)` e `contentReady` nunca abriria — a Home ficaria em
    // esqueleto para sempre numa fonte só de canais.
    const src = corpo(HOME);
    assert.ok(
      /if \(!hasVod\) \{ setRailsDone\(true\); return; \}/.test(src),
      'uma fonte só de canais nunca marca railsDone — a Home trava em esqueleto',
    );
  });

  it('`contentReady` espera as fileiras', () => {
    const src = corpo(HOME);
    assert.ok(/const contentReady = railsDone;/.test(src),
      'contentReady mudou de forma — as fileiras podem renderizar antes da ordenação final');
  });
});

describe('os esqueletos reservam a altura CERTA', () => {
  /**
   * ⚠️ MEDIDO NA HOME DE PRODUÇÃO, não estimado:
   *   seção de pôster ... 493px   (card 360)
   *   seção de canais ... 252px   (card 177)
   *   15 fileiras, 7.278px de altura total
   *
   * As três fileiras de CANAIS chamavam `RailSkeleton` sem `cardH`, caindo no
   * default `POSTER_H` = 360. Reservavam 493px para uma seção de 252px: 241px de
   * erro, três vezes. Quando os canais chegavam, tudo abaixo subia ~723px.
   */
  it('`RailSkeleton` não tem default silencioso', () => {
    // ⚠️ O DEFAULT ERA O BUG. Ele torna o erro invisível na chamada — quem
    // escreve `<RailSkeleton title=... />` não vê que acabou de reservar 360px.
    const src = corpo(HOME);
    assert.ok(
      /cardW: number; cardH: number/.test(src),
      '`cardW`/`cardH` voltaram a ser opcionais — uma chamada sem eles reserva '
        + 'silenciosamente a altura de um pôster',
    );
    assert.ok(
      !/cardH = POSTER_H/.test(src),
      'o default POSTER_H voltou — foi ele que fez as fileiras de canais '
        + 'reservarem 360px para cards de 177px',
    );
  });

  it('as fileiras de canais reservam a altura de um canal', () => {
    const src = corpo(HOME);
    const semAltura = src.split('\n')
      .filter((l) => l.includes('<RailSkeleton') && !l.includes('cardH='));
    assert.deepEqual(semAltura, [], 'uma fileira voltou a reservar a altura errada');
  });

  it('as dimensões vêm da FONTE, não de cópias', () => {
    // ⚠️ `LIVE_CARD_W/H` eram literais copiados de `LiveCard.tsx`, "mantidos em
    // sincronia por comentário". A mesma classe de bomba-relógio.
    const src = corpo(HOME);
    assert.ok(!/const LIVE_CARD_[WH] = \d+/.test(src), 'as dimensões do card ao vivo voltaram a ser copiadas');
    assert.ok(/from '\.\.\/ui\/ChannelCard'/.test(src), 'a altura do card de canal não vem do componente');
  });

  it('o esqueleto de filmes cobre a dobra, e só', () => {
    // ⚠️ Reservar a altura CERTA é impossível — o número de fileiras vem do
    // servidor (medido: 12). Fingir 3 e entregar 12 insere ~4.400px acima de
    // tudo. Reserva-se o que se VÊ: numa TV 1080p sobram 660px sob o hero de
    // 420px, e uma fileira mede 493px — cabe uma inteira e um terço da segunda.
    const src = corpo(HOME);
    assert.ok(
      /\[0, 1\]\.map\(\(r\) => <RailSkeleton/.test(src),
      'o esqueleto de filmes voltou a fingir um número de fileiras que não '
        + 'corresponde nem ao que cabe na tela nem ao que chega',
    );
  });
});

describe('nenhuma seção tem um buraco de altura zero', () => {
  /**
   * ⚠️ O ÚLTIMO FLICKER: *"ainda tem um breve flicker de conteúdo já carregado
   * brevemente quando abre o app"*.
   *
   * A seção de filmes reservava com `!contentReady && hasVod`. Mas `hasVod`
   * deriva de `activeSource`, que vem da REDE e não tem cache local — no 1º
   * render ele é `false`, a condição inteira dá `false`, e o ramo cai no `.map()`
   * de um `sortedRails` ainda vazio. Renderiza NADA.
   *
   * Três saltos de altura onde devia haver um:
   *   0px → (hasVod chega) ~986px de esqueleto → (contentReady) 5.916px reais.
   *
   * E o "conteúdo já carregado" era real: `fetchLiveNow` tem cache em
   * localStorage (8 min), então ao reabrir o app a fileira de ESPORTES resolve em
   * ~1 frame e pinta conteúdo de verdade enquanto todo o resto ainda é esqueleto
   * — e então a página se reorganiza duas vezes embaixo dela.
   */
  it('a seção de filmes reserva enquanto ainda não se sabe', () => {
    const src = corpo(HOME);
    assert.ok(
      !/!contentReady && hasVod \? <HomeSkeleton/.test(src),
      'a reserva dos filmes voltou a depender de `hasVod`, que é false no 1º '
        + 'render — abre um buraco de altura zero e a página salta três vezes',
    );
    assert.ok(/\{!contentReady \? <HomeSkeleton/.test(src), 'a seção de filmes deixou de reservar');
  });

  it('as fileiras de canais reservam desde o 1º frame', () => {
    // ⚠️ A FRONTEIRA: estas usam `sourceLoading`, que nasce `true`
    // (`useState<LoadStatus>('loading')` no App) — logo já reservam no 1º render.
    // Só a de filmes tinha o buraco. Este teste impede que alguém "uniformize"
    // as quatro pelo padrão errado.
    const src = corpo(HOME);
    const gates = src.split('\n')
      .filter((l) => l.includes('RailSkeleton title') === false && l.trim().startsWith('{sourceLoading'));
    assert.ok(gates.length >= 3, 'as fileiras de canais deixaram de gatear por sourceLoading');
  });
});
