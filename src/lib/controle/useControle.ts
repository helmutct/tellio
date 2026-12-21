/**
 * O celular como entrada e controle da TV, e a lista que chega ao app do
 * celular. Liga o servidor nativo ao `Porteiro` e às telas.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { CACHE_KEYS } from '../cacheRegistry';
import { conferir, lerLista, ListaInvalida, montarCredencial, type Lista } from '../provedor/fonte';
import { acharChave } from '../provedor/chaveTmdb';
import { gravarChave, lerChave, testarChave } from '../provedor/tmdb';
import { lerLink } from '../provedor/xtream';
import { isRealTv } from '../../webShell/deviceClass';
import { Porteiro, type Celular } from './porteiro';
import { CODIGO, ControleLocal } from './ponte';
import { lerConviteDoApp } from './conviteDoApp';
import type { Acao, Comando, EstadoDaTv, Resposta } from './protocolo';

/** Algo que só a pessoa diante da TV pode autorizar. */
export interface Pedido { tipo: 'trocar' | 'levar' | 'entrar'; nome: string; alvo: string; responder: (sim: boolean) => void }
export interface Controle {
  /** Este aparelho recebe celulares? Só Android TV. */
  ativo: boolean;
  convite: { url: string; ate: number } | null;
  /** Não há rede de casa em que o celular alcance esta TV. */
  semRede: boolean;
  abrirConvite: (para?: 'tmdb') => void;
  fecharConvite: () => void;
  celulares: { id: string; nome: string; em: number }[];
  remover: (id: string) => void;
  pedido: Pedido | null;
  /** Conferindo uma lista que acabou de chegar. */
  conferindo: boolean;
}

const PEDIDO_VALE_MS = 60_000;

function lerCelulares(): Celular[] {
  try {
    const l = JSON.parse(localStorage.getItem(CACHE_KEYS.celulares) || '[]') as Celular[];
    return Array.isArray(l) ? l.filter((c) => c?.id && c.chave) : [];
  } catch { return []; }
}
function gravarCelulares(l: Celular[]): void { localStorage.setItem(CACHE_KEYS.celulares, JSON.stringify(l)); }
const semChave = (l: Celular[]) => l.map(({ id, nome, em }) => ({ id, nome, em }));
const linkDa = (l: Lista) => l.tipo === 'm3u' ? l.url ?? '' : `${l.base}/get.php?${new URLSearchParams({ username: l.usuario, password: l.senha, type: 'm3u_plus', output: 'ts' })}`;

export function useControle(o: {
  aoReceberLista: (l: Lista) => void;
  aoEscrever: (q: string) => void;
  aoAgir: (a: Acao) => void;
  estado: () => EstadoDaTv;
}): Controle {
  const ativo = useMemo(() => Capacitor.getPlatform() === 'android' && isRealTv(), []);
  const [convite, setConvite] = useState<Controle['convite']>(null);
  const [semRede, setSemRede] = useState(false);
  const [celulares, setCelulares] = useState(() => semChave(lerCelulares()));
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const atual = useRef(o);
  useEffect(() => { atual.current = o; });
  const pedidoRef = useRef<Pedido | null>(null);

  const perguntar = useCallback((tipo: Pedido['tipo'], nome: string, alvo: string): Promise<boolean> => {
    if (pedidoRef.current) return Promise.resolve(false); // um de cada vez
    return new Promise((ok) => {
      const responder = (sim: boolean) => { clearTimeout(relogio); pedidoRef.current = null; setPedido(null); ok(sim); };
      const relogio = setTimeout(() => responder(false), PEDIDO_VALE_MS);
      pedidoRef.current = { tipo, nome, alvo, responder };
      setPedido(pedidoRef.current);
    });
  }, []);

  /** Confere e, se já há outra lista aqui, pergunta antes de trocar. */
  const receberLista = useCallback(async (d: Parameters<typeof montarCredencial>[0], tipo: 'trocar' | 'entrar', nome: string): Promise<Resposta> => {
    setConferindo(true);
    let l: Lista;
    try { l = await conferir(montarCredencial(d)); }
    catch (e) { return { ok: false, erro: e instanceof ListaInvalida ? e.motivo : 'sem-rede' }; }
    finally { setConferindo(false); }
    const antes = lerLista();
    if ((tipo === 'entrar' || (antes && antes.id !== l.id)) && !await perguntar(tipo, nome, new URL(l.base).hostname)) return { ok: false, erro: 'negado' };
    atual.current.aoReceberLista(l);
    return { ok: true };
  }, [perguntar]);

  const atender = useCallback(async (c: Comando, de: Celular): Promise<Resposta> => {
    switch (c.op) {
      case 'estado': return { ok: true, estado: { ...atual.current.estado(), temLista: !!lerLista(), temTmdb: !!lerChave() } };
      case 'tecla':
        // ⚠️ Um pedido na tela só se responde no controle DA TV: senão o próprio
        // celular autorizaria o que pediu.
        if (pedidoRef.current) return { ok: false, erro: 'confirme' };
        await ControleLocal.tecla({ codigo: CODIGO[c.tecla] });
        return { ok: true };
      case 'acao':
        if (c.acao.startsWith('volume')) await ControleLocal.volume({ sentido: c.acao === 'volume+' ? 1 : -1 });
        else if (c.acao === 'mudo') await ControleLocal.volume({ sentido: 0 });
        else if (pedidoRef.current) return { ok: false, erro: 'confirme' };
        else atual.current.aoAgir(c.acao);
        return { ok: true };
      case 'texto':
        if (pedidoRef.current) return { ok: false, erro: 'confirme' };
        if (lerLista()) atual.current.aoEscrever(c.texto);
        return { ok: true };
      case 'lista': return receberLista(c, 'trocar', de.nome);
      case 'tmdb': {
        if (!c.chave) { gravarChave(''); return { ok: true }; }
        const r = await testarChave(c.chave);
        if (r === 'ok') gravarChave(c.chave);
        return r === 'ok' ? { ok: true } : { ok: false, erro: r };
      }
      case 'levar': {
        const l = lerLista();
        if (!l) return { ok: false, erro: 'sem-lista' };
        return await perguntar('levar', de.nome, new URL(l.base).hostname) ? { ok: true, lista: { link: linkDa(l) } } : { ok: false, erro: 'negado' };
      }
      default: return { ok: false, erro: 'comando' };
    }
  }, [perguntar, receberLista]);

  const [porteiro] = useState(() => new Porteiro({
    ler: lerCelulares, gravar: gravarCelulares, atender: (c, de) => atenderRef.current(c, de),
    aoParear: () => { setCelulares(semChave(lerCelulares())); setConvite(null); },
  }));
  const atenderRef = useRef(atender);
  useEffect(() => { atenderRef.current = atender; }, [atender]);

  useEffect(() => {
    if (!ativo) return;
    const h = ControleLocal.addListener('pedido', (p) => {
      void porteiro.receber(p.corpo).then((r) => ControleLocal.responder({ id: p.id, ...r }));
    });
    void h.then(() => ControleLocal.iniciar()).catch(() => undefined);
    return () => { void h.then((x) => x.remove()); };
  }, [ativo, porteiro]);

  // Uma lista que já está no aparelho: o arquivo copiado pelo cabo, ou o botão
  // "levar" da página do controle, que abre este app no celular.
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    if (!lerLista()) {
      void ControleLocal.arquivoCopiado({ qual: 'lista' }).then(({ texto }) => {
        const linhas = texto.split(/\r?\n/).map((x) => x.trim());
        // Um link de painel; ou, num arquivo que é só o endereço de uma lista M3U, esse endereço.
        const link = linhas.find((x) => lerLink(x)) ?? (texto.includes('#EXTINF') ? undefined : linhas.find((x) => /^https?:\/\/\S+$/i.test(x)));
        if (link && !lerLista()) void receberLista({ link }, 'trocar', '');
      }).catch(() => undefined);
    }
    void ControleLocal.arquivoCopiado({ qual: 'tmdb' }).then(async ({ texto }) => {
      const chave = acharChave(texto);
      if (chave && await testarChave(chave) === 'ok') gravarChave(chave);
    }).catch(() => undefined);
    const abrir = (url: string | undefined) => {
      const link = url ? lerConviteDoApp(url) : null;
      const c = link ? lerLink(link) : null, l = lerLista();
      // O Android reentrega o mesmo convite ao reabrir o app; a lista já está aqui.
      if (!link || !/^https?:\/\//i.test(link)) return;
      if (l?.tipo === 'm3u' ? l.url === link : c && l && l.usuario === c.usuario && l.senha === c.senha && new URL(l.base).hostname === new URL(c.base).hostname) return;
      void receberLista({ link }, 'entrar', '');
    };
    void CapacitorApp.getLaunchUrl().then((r) => abrir(r?.url)).catch(() => undefined);
    const h = CapacitorApp.addListener('appUrlOpen', ({ url }) => abrir(url));
    return () => { void h.then((x) => x.remove()); };
  }, [receberLista]);

  const abrirConvite = useCallback((para?: 'tmdb') => {
    if (!ativo) return;
    void ControleLocal.iniciar().then(({ ip, porta }) => {
      setSemRede(!ip || !porta);
      if (!ip || !porta) { setConvite(null); return; }
      const v = porteiro.abrirConvite();
      setConvite({ url: `http://${ip}:${porta}/#${v.chave}${para ? '.tmdb' : ''}`, ate: v.ate });
    }).catch(() => { setConvite(null); setSemRede(true); });
  }, [ativo, porteiro]);
  const fecharConvite = useCallback(() => { porteiro.fecharConvite(); setConvite(null); }, [porteiro]);
  const remover = useCallback((id: string) => {
    gravarCelulares(lerCelulares().filter((c) => c.id !== id));
    setCelulares(semChave(lerCelulares()));
  }, []);

  return { ativo, convite, semRede, abrirConvite, fecharConvite, celulares, remover, pedido, conferindo };
}
