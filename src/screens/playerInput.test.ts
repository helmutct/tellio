/**
 * A tela de reprodução prendia o usuário — quatro formas distintas.
 *
 * O RELATO
 * ========
 * *"na TV tem mais de uma linha de controles, e os controles têm regras pra
 * aparecer e desaparecer, navegar em tudo por controle remoto às vezes não
 * funciona, ou se funciona, está difícil."*
 *
 * OS QUATRO DEFEITOS QUE ESTE ARQUIVO PRENDE
 * ==========================================
 *
 * **1. `OK` ativava o BOTÃO ERRADO.** O handler global desiste quando o alvo do
 * evento tem `role="button"` — e aí o `onKeyDown` daquele botão ativa a SI
 * MESMO. Como nada no app inteiro chama `blur()`, basta um clique de mouse ou um
 * toque anterior para o foco NATIVO ficar preso num botão. O anel visual segue
 * `focusIdx`; a ação vai para outro lugar. É o "às vezes não funciona".
 *
 * **2. A Norigin nunca era pausada no player.** `App.tsx` a pausa para o trailer
 * e para o diálogo de sair, mas não ao entrar na reprodução — então dois
 * sistemas de foco corriam em paralelo, sem sincronia.
 *
 * **3. `BACK` era PERDIDO durante o carregamento.** `osd` inicia `true`, mas na
 * fase de loading o componente retorna cedo e nem renderiza o OSD. O primeiro
 * BACK "escondia" algo invisível; era preciso apertar duas vezes. E a tela
 * mostra "‹ Voltar", prometendo que funciona.
 *
 * **4. `▼` não fazia nada na barra de controles.** Só `▲` saía. Com
 * `flexWrap: 'wrap'`, num celular a barra QUEBRA em duas linhas visuais — o
 * usuário vê duas linhas, tenta descer, e recebe silêncio.
 *
 * ⚠️ ESTE É UM TESTE SOBRE O FONTE (modelo de `focusGrouping.test.ts`): as
 * invariantes vivem em JSX e em efeitos, e não dá para extraí-las sem reescrever
 * a tela. O helper `corpo()` filtra comentários — sem isso, o comentário que
 * EXPLICA cada regra faria o teste passar com o código deletado.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { corpo } from '../lib/testSource';

const PLAYER = 'screens/PlayerScreen.tsx';

describe('o foco nativo não rouba o OK', () => {
  it('solta o foco do DOM depois de um clique', () => {
    // ⚠️ A CAUSA RAIZ do "às vezes o OK não funciona". Sem `blur()`, um clique
    // deixa `document.activeElement` num botão para sempre, e todo ENTER passa a
    // ativar aquele botão em vez do que está visualmente focado.
    const src = corpo(PLAYER);
    assert.ok(
      src.includes('.blur()'),
      'nada solta o foco nativo após um clique — o OK do controle passa a '
        + 'ativar sempre o último botão clicado, não o que está focado',
    );
  });

  it('a Norigin é pausada durante a reprodução', () => {
    // Dois sistemas de foco em paralelo. O padrão já existe no app
    // (`App.tsx` faz isso para o trailer e o diálogo de sair).
    // ⚠️ ASSERÇÃO SOBRE A CHAMADA, NÃO SOBRE A MENÇÃO. Uma versão anterior
    // buscava `pause(` solto — e SOBREVIVEU à mutação que removeu a chamada,
    // porque o `import { pause as pauseSpatial }` no topo já contém o texto.
    // Mesma armadilha que este repositório registra em outros testes.
    const src = corpo(PLAYER);
    assert.ok(
      /else pauseSpatial\(\)/.test(src),
      'a navegação espacial continua ativa no player, disputando o foco com o '
        + 'cursor próprio da tela — dois sistemas de foco sem sincronia',
    );
    assert.ok(
      /resumeSpatial\(\)/.test(src),
      'a navegação espacial nunca é retomada — as telas de erro e phone_only '
        + 'usam FocusButton e ficariam inalcançáveis',
    );
  });
});

describe('nenhuma tecla é engolida', () => {
  it('BACK sai da tela durante o carregamento', () => {
    // ⚠️ `loading` precisa de um early-return no handler, junto de
    // `error`/`phone_only` — senão o BACK cai no degrau que esconde o OSD, e o
    // OSD nem está na tela nessa fase.
    const src = corpo(PLAYER);
    assert.ok(
      /if \(loading\)[^\n]*\{[^\n]*onExit/.test(src) || /loading[^\n]*KEY\.BACK/.test(src),
      'o primeiro BACK é perdido durante o carregamento — o usuário aperta, '
        + 'nada acontece, e a tela mostra "‹ Voltar" prometendo o contrário',
    );
  });

});

describe('o que NÃO pode quebrar', () => {

  it('`error` e `phone_only` continuam saindo com BACK', () => {
    // Estas duas telas USAM a navegação espacial (`FocusButton` + `setFocus`),
    // então o gate de pause/resume não pode desligá-la nelas.
    const src = corpo(PLAYER);
    assert.ok(src.includes("phase === 'error'"), 'a tela de erro perdeu o tratamento de BACK');
    assert.ok(src.includes("phase === 'phone_only'"), 'a tela de celular perdeu o tratamento de BACK');
  });

  it('a barra continua podendo quebrar em duas linhas', () => {
    // ⚠️ MEDIDO: na TV (1920) os 8 botões cabem em 630px e NUNCA quebram; no
    // celular quebram sempre, e lá a navegação é por toque, onde duas linhas
    // não atrapalham. `flexWrap` é o padrão de 6 telas do app — trocá-lo por
    // `nowrap` divergiria do resto para resolver um problema que na TV não
    // existe. O conserto é o `▼` acima, não a geometria.
    const src = corpo(PLAYER);
    assert.ok(src.includes("flexWrap: 'wrap'"), 'o wrap foi removido — ver a medição no plano');
  });
});

describe('nenhuma ação é cometida por engano (Etapa 2)', () => {
  it('o cursor é a CHAVE do botão, não a posição', () => {
    // ⚠️ MEDIDO nas 4 transições reais da barra: pausar desloca os índices 2..6,
    // a chegada do EPG desloca 0..5. O pior caso é silencioso e destrutivo —
    // com o cursor em `play`, o EPG chegando sozinho fazia o índice 0 apontar
    // `startover`, e o próximo OK REINICIAVA o programa.
    const src = corpo(PLAYER);
    assert.ok(
      !/setFocusIdx|focusIdx/.test(src),
      'o cursor voltou a ser um índice — 6 dos 8 botões são condicionais, e a '
        + 'lista muda sozinha (EPG, faixas do stream)',
    );
    assert.ok(
      src.includes('reconcileFocus'),
      'a lista de controles muda sem revalidar o cursor contra ela',
    );
  });

  it('`▶` não sintoniza nem troca faixa', () => {
    // ⚠️ Numa lista vertical `◀▶` é o eixo de EXPLORAÇÃO. Trocar o canal que
    // está sendo assistido é destrutivo e o BACK não desfaz.
    const src = corpo(PLAYER);
    assert.ok(
      !/KEY\.ENTER \|\| code === KEY\.RIGHT/.test(src),
      '`▶` comete a ação num modal — troca o canal ou a faixa de áudio sem o '
        + 'usuário ter confirmado, e não há como desfazer',
    );
  });

  it('fechar um modal reexibe o OSD', () => {
    const src = corpo(PLAYER);
    for (const [re, alvo] of [
      [/setMiniGuide\(false\); showOsd\(\)/, 'o mini-guia'],
      [/setMenu\(null\); showOsd\(\)/, 'o menu de faixas'],
    ] as [RegExp, string][]) {
      assert.ok(re.test(src), `fechar ${alvo} deixa a tela nua — o ramo retorna antes do showOsd`);
    }
  });

});

describe('o toque tem saída — o público sem tecla BACK (Etapa 3)', () => {
  it('a área do vídeo ALTERNA o OSD, não só revela', () => {
    // ⚠️ MEDIDO NO NAVEGADOR (harness `?player=1&touch=1`): visível → oculto →
    // visível. Antes o `onClick={showOsd}` só revelava, e como `showOsd`
    // RE-ARMA o timer, tocar para esconder garantia mais 4,5 s de controles.
    // Sem tecla BACK, não existia caminho nenhum para assistir sem OSD.
    const src = corpo(PLAYER);
    assert.ok(!/onClick=\{showOsd\}/.test(src), 'a área do vídeo voltou a só revelar o OSD');
    assert.ok(
      /e\.target !== e\.currentTarget/.test(src),
      'o toggle dispara para qualquer toque que borbulhe — cada ação da barra '
        + 'fecharia o OSD que a mostrou',
    );
    // ⚠️ A ASSERÇÃO PRECISA DO `if (osd)`. Sem ele a regex casava com a escada
    // do BACK, que tem a MESMA linha — a mutação que trocava o toggle por
    // `showOsd()` sobrevivia, porque o texto continuava existindo noutro ramo.
    assert.ok(
      /if \(osd\) esconder\(\); else showOsd\(\)/.test(src),
      'o toque na área do vídeo voltou a só REVELAR — sem tecla BACK, não há '
        + 'caminho para assistir sem controles',
    );
  });

  it('um modal aberto é fechado pelo toque fora', () => {
    // ⚠️ ESTE RAMO NASCEU DE UM DEFEITO QUE EU MESMO CRIEI. Com o toggle ligado
    // e o mini-guia aberto (painel de 480px à direita), o toque na área do vídeo
    // alternava o OSD com o modal ainda por cima — pior que não fazer nada.
    const src = corpo(PLAYER);
    assert.ok(/if \(miniGuide\) \{ setMiniGuide\(false\)/.test(src), 'o toque fora não fecha o mini-guia');
    assert.ok(/if \(menu\) \{ setMenu\(null\)/.test(src), 'o toque fora não fecha o menu de faixas');
  });

  it('os dois modais têm × visível', () => {
    // ⚠️ `TracksMenu` cobre a tela com um FILL, então o toque "fora" NUNCA
    // borbulha até a raiz — verificado antes de escrever. Por isso ele tem o
    // seu próprio backdrop, e ambos têm o ×. Padrão de `GuideGrid:259`, cujo
    // comentário já dizia ser *"the ONLY way out on touch"*.
    const src = corpo(PLAYER);
    assert.ok(/function CloseX/.test(src), 'o × dos modais sumiu');
    assert.equal((src.match(/<CloseX /g) ?? []).length, 2, 'um dos dois modais ficou sem ×');
  });

  it('o scrubber não perde o arrasto para o pan da página', () => {
    const src = corpo(PLAYER);
    assert.ok(
      /touchAction: onSeek \? 'none' : undefined/.test(src),
      'sem touchAction o browser dispara pointercancel no meio do arrasto — o '
        + 'cursor escapa da mão',
    );
  });

  it('nenhum alvo de toque fica abaixo de 44px', () => {
    // ⚠️ MEDIDO NOS DOIS SENTIDOS no navegador: com a correção, menor alvo 44;
    // sem ela, 5 botões caem para 42 (channels, prev, favorite, tracks, aspect).
    const src = corpo(PLAYER);
    // ⚠️ MESMA ARMADILHA: o `CloseX` também declara `minWidth: 44`, então a
    // regex solta sobrevivia à remoção do padding do CtrlButton. O `padding:
    // small` é o que identifica ESTE alvo — é o do ramo do celular.
    assert.ok(
      /minWidth: 44, minHeight: 44, padding: small/.test(src),
      'os alvos secundários voltaram a 42px no celular (abaixo dos 44 do HIG)',
    );
    assert.ok(/WebkitTapHighlightColor: 'transparent'/.test(src), 'o Android voltou a pintar um retângulo cinza a cada toque');
  });
});

describe('o modelo de teclas está completo (Etapa 4)', () => {




  it('os textos de ajuda não mentem', () => {
    // ⚠️ `hintLive` prometia só `CH ±` e `hintControls` dizia que só `▲` sai.
    // Ambos descreviam o modelo antigo. 8 locales, nenhuma chave nova.
    const i18n = corpo('lib/i18n.ts');
    assert.equal((i18n.match(/▲ ▼ \/ CH ±/g) ?? []).length, 8, 'hintLive não foi atualizado nas 8 locales');
    // ⚠️ E ESTA CASAVA COM O TEXTO JÁ CORRIGIDO: `▲ ▼ / CH ±  Channel` contém
    // `CH ± ` seguido de espaço. A asserção precisa do que caracteriza o texto
    // ANTIGO — `CH ±` SEM o `▲ ▼ /` na frente.
    assert.ok(
      !/(?<!▲ ▼ \/ )CH ±/.test(i18n),
      'um hintLive ainda promete só CH ± — o texto descreve o modelo antigo',
    );
  });
});

describe('avançar com as setas', () => {
  it('cada toque renova o prazo da prévia', () => {
    const src = corpo('screens/PlayerScreen.tsx');
    const i = src.indexOf('const commitSeek'), adiado = src.slice(src.indexOf('return;', i), src.indexOf('commitTimer.current = setTimeout', i));
    assert.ok(/scrubPinnedAt\.current = Date\.now\(\)/.test(adiado), 'a posição seguinte apaga o alvo antes do salto');
  });
});

describe('a linha do tempo', () => {
  it('não vira uma caixa cinza quando o foco muda', () => {
    const src = corpo('screens/PlayerScreen.tsx');
    const i = src.indexOf("backgroundClip: 'content-box'");
    const estilo = src.slice(src.lastIndexOf('style={{', i), i);
    assert.ok(i > 0 && !/\bbackground:/.test(estilo), 'o atalho `background` apaga o `backgroundClip` quando o foco muda');
  });
});

describe('sair do player', () => {
  const app = corpo('App.tsx');
  it('o fim do vídeo sai pelo mesmo caminho do Voltar', () => {
    const i = app.indexOf('onEnded: () => {');
    const fim = app.slice(i, app.indexOf('healSource', i));
    assert.ok(/requestExitRef\.current\(\)/.test(fim) && !/exitPlayerRef/.test(fim), 'o Voltar seguinte recomeça o filme que acabou');
  });
  it('só desfaz o endereço quando ele é o do vídeo', () => {
    assert.ok(/current\(\)\.startsWith\('\/watch\/'\)\) \{ navHistory\.back\(\); return; \}/.test(app), 'sair de um filme que não abriu pula uma tela');
  });
});

describe('o player do Android', () => {
  const kt = readFileSync(new URL('../../android/app/src/main/java/io/github/helmutct/tellio/player/ExoPlayerPlugin.kt', import.meta.url), 'utf8');
  it('para e solta a conexão fora da tela', () => {
    const i = kt.indexOf('override fun handleOnStop()');
    assert.ok(i > 0 && /exo\.stop\(\)/.test(kt.slice(i, i + 700)), 'o filme continua tocando na tela inicial da TV');
  });
  it('carregar não é pausar', () => {
    assert.ok(/ev\.put\("paused", !exo\.playWhenReady\)/.test(kt), 'a tela volta a dizer "pausado" depois de cada salto');
    assert.ok(!/onIsPlayingChanged/.test(kt), '`isPlaying` é falso enquanto carrega');
  });
  it('o episódio seguinte não herda a duração do anterior', () => {
    const js = corpo('player/androidExo.ts'), i = js.indexOf('  play(envelope');
    assert.ok(/this\.lastDurationMs = 0/.test(js.slice(i, js.indexOf('armBudget();', i))), 'a barra e o "a seguir" saem errados');
  });
});
