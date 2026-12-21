/** Um pedido que só quem está diante da tela autoriza. Começa no "não". */
import { useEffect, useRef, useState } from 'react';
import type { Pedido } from '../lib/controle/useControle';
import { useT } from '../lib/i18n';
import { teclaDe, KEY } from '../lib/remote';
import { ConfirmDialog } from './ConfirmDialog';

export function PedidoDoCelular({ pedido }: { pedido: Pedido }) {
  const t = useT();
  const [foco, setFoco] = useState<'cancel' | 'confirm'>('cancel');
  const focoRef = useRef(foco);
  useEffect(() => { focoRef.current = foco; }, [foco]);
  useEffect(() => {
    // Na captura e parando ali: nem a tela de baixo nem o player veem estas teclas.
    const aoTeclar = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      e.preventDefault();
      const k = teclaDe(e);
      if (k === KEY.LEFT) setFoco('cancel');
      else if (k === KEY.RIGHT) setFoco('confirm');
      else if (k === KEY.ENTER) pedido.responder(focoRef.current === 'confirm');
      else if (k === KEY.BACK) pedido.responder(false);
    };
    window.addEventListener('keydown', aoTeclar, true);
    return () => window.removeEventListener('keydown', aoTeclar, true);
  }, [pedido]);
  const v = { name: pedido.nome, host: pedido.alvo };
  const [titulo, corpo] = pedido.tipo === 'levar' ? [t('ask.sendTitle'), t('ask.sendBody', v)]
    : pedido.tipo === 'trocar' ? [t('ask.replaceTitle'), t('ask.replaceBody', v)]
      : [t('ask.useTitle'), t('ask.useBody', v)];
  return (
    <ConfirmDialog title={titulo} body={corpo} cancelLabel={t('ask.no')} confirmLabel={t('ask.yes')} focus={foco}
      onCancel={() => pedido.responder(false)} onConfirm={() => pedido.responder(true)} />
  );
}
