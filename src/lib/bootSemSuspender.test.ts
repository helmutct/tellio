/**
 * FASE 0 — os 667 ms não eram a detecção. E também não eram o `await`.
 *
 * A série da TV mostrava ~680 ms entre `pre-detect` e `android tv detect`, e a
 * suspeita óbvia era o Capacitor. Instrumentei os DOIS LADOS do await:
 *
 *     detect: entrou              @935ms     ← entra
 *     detect: saindo (tizen/web)  @935ms     ← sai no MESMO milissegundo
 *     detect: retornou (+667ms)   @1602ms    ← o await só retoma aqui
 *
 * A função não fazia nada — o tempo estava na suspensão. Removi a suspensão e o
 * marco caiu para 0-1 ms.
 *
 * ⚠️ MAS O TEMPO MIGROU: `render called` passou de ~20 ms para ~670 ms, e o
 * total da abertura não mudou. O custo real é a TV AVALIANDO o módulo `App` no
 * `await import('./App')` (com `inlineDynamicImports` não há rede, só
 * compilação). O `await` anterior cedia a thread cedo e a TV adiantava esse
 * trabalho ali, então o marco cobrava no lugar errado.
 *
 * O que estes testes prendem é a FORMA — não suspender sem ter o que esperar, e
 * não quebrar o Android nativo ao fazê-lo. Não prendem um ganho de tempo,
 * porque a medição não o sustenta.
 *
 * ⚠️ E o comentário de `main.tsx` afirmava "zero added latency" para Tizen —
 * era verdade sobre a DETECÇÃO e falso sobre a ESPERA. Ninguém desconfiaria
 * lendo o código; foi preciso medir os dois lados.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from './testSource';

describe('o boot não cede a thread à toa', () => {
  it('o await é CONDICIONADO a haver ponte nativa', () => {
    // ⚠️ ANCORADO NA EXPRESSÃO INTEIRA, não no nome `precisaConsultarPonteNativa`
    // — ele também aparece no import do topo, e a versão que procurasse o nome
    // solto sobreviveria à mutação que devolve o `await` incondicional. É a
    // sexta vez que este repositório paga por essa armadilha.
    const src = corpo('main.tsx');
    assert.ok(
      /precisaConsultarPonteNativa\(\) \? await detectAndroidTv\(\) : null/.test(src),
      'o boot voltou a suspender sem ter o que esperar — 667 ms medidos na TV',
    );
  });

  it('a checagem é síncrona (não devolve promessa)', () => {
    // Se ela virar `async`, o `? :` acima continua compilando e o ganho some
    // inteiro: chamá-la já seria a suspensão que se quis evitar.
    const src = corpo('lib/androidTv.ts');
    assert.ok(
      /export function precisaConsultarPonteNativa\(\): boolean/.test(src),
      'a checagem virou assíncrona — voltou a suspender o boot',
    );
  });

  it('o Android nativo CONTINUA esperando', () => {
    // A FRONTEIRA, e sem ela "nunca esperar" passaria nos dois testes acima
    // enquanto quebra o Android TV: `deviceClass.ts` é lido como const de
    // módulo no primeiro import de App, então o override TEM de chegar antes.
    const src = corpo('main.tsx');
    assert.ok(/await detectAndroidTv\(\)/.test(src), 'o Android nativo deixou de consultar a ponte');
    const antesDoImport = src.indexOf('await detectAndroidTv()') < src.indexOf("await import('./App')");
    assert.ok(antesDoImport, 'a detecção passou a rodar DEPOIS do import de App — o override chega tarde');
  });

  it('e a checagem RESPONDE sim num Android nativo', () => {
    // ⚠️ ESTE TESTE NASCEU DE UM SOBREVIVENTE. A mutação que troca o corpo de
    // `precisaConsultarPonteNativa` por `return false` desliga a detecção de
    // Android TV inteira — o `? :` nunca escolhe o ramo do await — e os quatro
    // testes acima continuavam verdes: todos olhavam `main.tsx`, e a mutação
    // estava em `androidTv.ts`. Testar a ESTRUTURA de um arquivo não protege o
    // COMPORTAMENTO de outro.
    //
    // A asserção é sobre os dois sinais que a decisão usa, e falha tanto para
    // `return false` quanto para `return true`.
    const src = corpo('lib/androidTv.ts');
    const i = src.indexOf('export function precisaConsultarPonteNativa');
    const corpoFn = src.slice(i, src.indexOf('}', i));
    assert.ok(/Capacitor\.isNativePlatform\(\)/.test(corpoFn),
      'a checagem não pergunta se é plataforma nativa — Android TV nunca é detectado');
    assert.ok(/getPlatform\(\) === 'android'/.test(corpoFn),
      'a checagem não distingue android: iOS entraria no ramo da ponte');
  });

  it('detectAndroidTv continua com o teto de tempo', () => {
    // Uma ponte nativa ausente devolve promessa que NUNCA resolve — e o `catch`
    // não dispara, porque não há rejeição. O timeout é o que impede a tela preta
    // permanente; simplificar a função não pode levá-lo junto.
    const src = corpo('lib/androidTv.ts');
    assert.ok(/withTimeout\(/.test(src), 'o teto sumiu: uma ponte travada volta a ser tela preta');
    assert.ok(/DETECT_TIMEOUT_MS/.test(src), 'o teto perdeu o valor nomeado');
  });
});
