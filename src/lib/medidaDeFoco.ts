/**
 * A medida de layout que a Norigin usa para navegar — as MESMAS contas, com uma
 * fração das leituras.
 *
 * O CUSTO QUE ISTO CORTA
 * ======================
 * A Norigin mede um focável somando `offsetLeft/offsetTop` de TODOS os
 * ancestrais (`getRect` em norigin-spatial-navigation-core), e faz isso duas
 * vezes por focável: o nó e o pai dele. Numa tela com o canvas de 1920 escalado,
 * a rota, a área de rolagem, a fileira e o card, isso dá ~90 leituras de layout
 * por focável.
 *
 * Medido na TV Xiaomi (2026-12-21), documento limpo, sem rastreador: cada
 * leitura custa ~16 µs. Andar uma casa numa fileira de 28 pôsteres da Home
 * fazia ~2.500 leituras — ~40 ms por tecla só de medir.
 *
 * COMO
 * ====
 * Os irmãos de uma fileira têm os mesmos ancestrais, então a soma de cada
 * ancestral é guardada durante a RAJADA de medições — o trecho síncrono em que a
 * Norigin mede os irmãos — e descartada no microtask seguinte. Por focável
 * sobram ~10 leituras: as do próprio nó e as do pai dele.
 *
 * ⚠️ POR QUE O CACHE NÃO PODE DURAR MAIS QUE UMA RAJADA: entre duas rajadas o
 * React pode ter mudado o DOM (uma fileira montou acima, a página rolou), e a
 * soma guardada ficaria velha. DENTRO de uma rajada síncrona nada muda o layout:
 * só JS muda o DOM, e o JS que está rodando é a própria medição.
 *
 * `Promise.resolve().then`, e não `queueMicrotask`, porque este código também
 * roda no Chromium ~69 do Tizen, que não tem `queueMicrotask`.
 */
import type { FocusableComponent, FocusableComponentLayout } from '@noriginmedia/norigin-spatial-navigation';

/** O pedaço do HTMLElement que a medida lê — e o que os testes imitam. */
export interface NoMedivel {
  /** `Element | null` no DOM; `unknown` para que os testes possam imitar. */
  offsetParent: unknown;
  offsetLeft: number;
  offsetTop: number;
  offsetWidth: number;
  offsetHeight: number;
  scrollLeft: number;
  scrollTop: number;
  parentElement: unknown;
}

interface Ponto { left: number; top: number }
interface Caixa extends Ponto { width: number; height: number }

const ORIGEM: Ponto = { left: 0, top: 0 };

let acumulados: Map<NoMedivel, Ponto> | null = null;
let caixas: Map<NoMedivel, Caixa> | null = null;

function abrirRajada(): void {
  if (acumulados) return;
  acumulados = new Map();
  caixas = new Map();
  void Promise.resolve().then(() => { acumulados = null; caixas = null; });
}

/** `(offsetLeft - scrollLeft)` deste elemento e de todos os `offsetParent` acima dele. */
function acumulado(el: NoMedivel | null): Ponto {
  if (!el) return ORIGEM;
  const guardado = acumulados!.get(el);
  if (guardado) return guardado;
  const acima = acumulado(el.offsetParent as NoMedivel | null);
  const p = { left: acima.left + el.offsetLeft - el.scrollLeft, top: acima.top + el.offsetTop - el.scrollTop };
  acumulados!.set(el, p);
  return p;
}

/** O `getRect` da Norigin: a posição do nó somada à dos `offsetParent` acima. */
function caixa(no: NoMedivel): Caixa {
  const guardada = caixas!.get(no);
  if (guardada) return guardada;
  const acima = acumulado(no.offsetParent as NoMedivel | null);
  const c = {
    left: no.offsetLeft + acima.left,
    top: no.offsetTop + acima.top,
    width: no.offsetWidth,
    height: no.offsetHeight,
  };
  caixas!.set(no, c);
  return c;
}

type Medida = Omit<FocusableComponentLayout, 'node'>;

/** O `measureLayout` da Norigin, com o resultado idêntico. */
export function medir(no: NoMedivel | null | undefined): Medida {
  const pai = no?.parentElement as NoMedivel | null | undefined;
  if (!no || !pai) return { x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
  abrirRajada();
  const relativa = caixa(pai);
  const c = caixa(no);
  return {
    x: c.left - relativa.left,
    y: c.top - relativa.top,
    width: c.width,
    height: c.height,
    left: c.left,
    top: c.top,
    right: c.left + c.width,
    bottom: c.top + c.height,
  };
}

/**
 * A medida ADIADA: só lê o layout quando alguém lê um campo, e então guarda.
 *
 * A Norigin mede cada item no `addFocusable`, isto é, no registro, e quase
 * nunca usa essa medida: na navegação ela mede de novo tudo o que tiver mais de
 * 16 ms (`smartNavigate`), e as fileiras com `nextFocusResolver` nem olham a
 * geometria. Só que medir no registro custa caro, porque o React registra os
 * itens um a um no meio dos efeitos que mexem no DOM: cada medida força um
 * layout INTEIRO da página. Medido na abertura da Home, na TV Xiaomi
 * (2026-12-21): 15 layouts de ~60 ms, mais estilo, 1,2 s travados, para nada.
 *
 * Adiada, a medida que ninguém lê não custa nada, e a que é lida sai IGUAL ou
 * mais nova (do momento da leitura, não do registro). A navegação lê logo
 * depois de pedir, na mesma tarefa, e por isso não muda de resultado.
 */
export function medidaAdiada(no: NoMedivel | null | undefined): Medida {
  let m: Medida | null = null;
  const lida = () => (m ??= medir(no));
  return {
    get x() { return lida().x; },
    get y() { return lida().y; },
    get width() { return lida().width; },
    get height() { return lida().height; },
    get left() { return lida().left; },
    get top() { return lida().top; },
    get right() { return lida().right; },
    get bottom() { return lida().bottom; },
  };
}

/** Para o `init({ layoutAdapter })` da Norigin: troca só a medida, o resto fica. */
export const medidaDeFoco = {
  measureLayout: (component: FocusableComponent): Promise<FocusableComponentLayout> => {
    const layout = medidaAdiada(component.node as NoMedivel | null) as FocusableComponentLayout;
    // Atribuído, não espalhado: `{ ...m }` leria os getters e mediria na hora.
    layout.node = component.node;
    return Promise.resolve(layout);
  },
};
