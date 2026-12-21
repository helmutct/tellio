/**
 * Uma linha de botões que, para o controle remoto, ocupa a largura toda. Sem ela, quem
 * chega de outra coluna pula a linha inteira ou cai no botão que estiver mais perto.
 * `entrada` é o botão que recebe o foco ao chegar (por exemplo, o que está selecionado).
 */
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';

export function Faixa({ k, style, className, entrada, children }: {
  k: string; style: React.CSSProperties; className?: string; entrada?: string; children: React.ReactNode;
}) {
  const { ref, focusKey } = useFocusable({ focusKey: k, saveLastFocusedChild: false, preferredChildFocusKey: entrada });
  return <FocusContext.Provider value={focusKey}><div ref={ref} className={className} style={style}>{children}</div></FocusContext.Provider>;
}
