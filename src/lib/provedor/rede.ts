/**
 * Pedidos à rede. Tenta o `fetch` da WebView; se ela barrar por CORS ou por
 * conteúdo misto e houver camada nativa, refaz o pedido por fora dela.
 *
 * ⚠️ As mensagens de erro NUNCA levam a URL: ela contém usuário e senha.
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';

export type MotivoDaFalha = 'sem-rede' | 'tempo' | 'resposta' | `http-${number}`;
export class FalhaDeRede extends Error {
  constructor(public readonly motivo: MotivoDaFalha) { super(motivo); this.name = 'FalhaDeRede'; }
}

export async function pedirTexto(url: string, opcoes: { prazoMs?: number; cabecalhos?: Record<string, string> } = {}): Promise<string> {
  const prazo = opcoes.prazoMs ?? 25_000;
  const corte = new AbortController();
  const relogio = setTimeout(() => corte.abort(), prazo);
  try {
    const r = await fetch(url, { signal: corte.signal, headers: opcoes.cabecalhos, credentials: 'omit' });
    if (!r.ok) throw new FalhaDeRede(`http-${r.status}`);
    return await r.text();
  } catch (e) {
    if (e instanceof FalhaDeRede) throw e;
    if (corte.signal.aborted) throw new FalhaDeRede('tempo');
    if (!Capacitor.isNativePlatform()) throw new FalhaDeRede('sem-rede');
  } finally { clearTimeout(relogio); }
  try {
    const r = await CapacitorHttp.get({ url, headers: opcoes.cabecalhos, responseType: 'text', connectTimeout: prazo, readTimeout: prazo });
    if (r.status < 200 || r.status >= 300) throw new FalhaDeRede(`http-${r.status}`);
    return typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
  } catch (e) {
    throw e instanceof FalhaDeRede ? e : new FalhaDeRede('sem-rede');
  }
}

export async function pedirJson(url: string, opcoes?: { prazoMs?: number; cabecalhos?: Record<string, string> }): Promise<unknown> {
  const corpo = await pedirTexto(url, opcoes);
  try { return JSON.parse(corpo); } catch { throw new FalhaDeRede('resposta'); }
}

/** Executa no máximo `n` por vez. O painel aceita uma conexão por conta e a TV é fraca. */
export function comLimite(n: number): <T>(f: () => Promise<T>) => Promise<T> {
  let ativos = 0;
  const fila: Array<() => void> = [];
  const solta = () => { ativos--; fila.shift()?.(); };
  return (f) => new Promise((ok, falha) => {
    const roda = () => { ativos++; f().then(ok, falha).finally(solta); };
    if (ativos < n) roda(); else fila.push(roda);
  });
}
