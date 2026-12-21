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

const cabecalho = (h: Record<string, string> | undefined, nome: string) =>
  Object.entries(h ?? {}).find(([k]) => k.toLowerCase() === nome)?.[1] ?? null;

function deBase64(s: string): Uint8Array {
  const bin = atob(s.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Os bytes, para quem precisa acertar os acentos ou descompactar (lista M3U, guia XMLTV). */
export async function pedirBytes(url: string, opcoes: { prazoMs?: number } = {}): Promise<{ bytes: Uint8Array; tipo: string | null }> {
  const prazo = opcoes.prazoMs ?? 25_000;
  const corte = new AbortController();
  const relogio = setTimeout(() => corte.abort(), prazo);
  try {
    const r = await fetch(url, { signal: corte.signal, credentials: 'omit' });
    if (!r.ok) throw new FalhaDeRede(`http-${r.status}`);
    return { bytes: new Uint8Array(await r.arrayBuffer()), tipo: r.headers.get('content-type') };
  } catch (e) {
    if (e instanceof FalhaDeRede) throw e;
    if (corte.signal.aborted) throw new FalhaDeRede('tempo');
    if (!Capacitor.isNativePlatform()) throw new FalhaDeRede('sem-rede');
  } finally { clearTimeout(relogio); }
  try {
    // Na camada nativa, `arraybuffer` volta como base64.
    const r = await CapacitorHttp.get({ url, responseType: 'arraybuffer', connectTimeout: prazo, readTimeout: prazo });
    if (r.status < 200 || r.status >= 300) throw new FalhaDeRede(`http-${r.status}`);
    const d: unknown = r.data;
    const bytes = typeof d === 'string' ? deBase64(d) : d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array();
    return { bytes, tipo: cabecalho(r.headers, 'content-type') };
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
