/**
 * Bytes de lista e de guia viram texto sem estragar os acentos.
 *
 * Muita lista brasileira, portuguesa, espanhola e francesa vem em latin-1 /
 * cp1252 dizendo que é UTF-8, ou sem dizer nada. Lido como UTF-8, "Crítico"
 * vira "Cr�tico". A ordem de confiança, a mesma do servidor antigo:
 *
 * 1. UTF-8 estrito: quando passa, quase sempre é o certo (e é o caso de toda
 *    lista em alfabeto asiático).
 * 2. A codificação declarada (cabeçalho HTTP ou `<?xml encoding>`), se não for
 *    UTF-8.
 * 3. cp1252, que cobre os acentos ocidentais e as aspas curvas.
 *
 * Bytes que já chegam com `U+FFFD` foram estragados antes de sair do provedor:
 * isso ninguém conserta.
 */

const UTF8 = /^(utf-?8|us-?ascii|ascii)$/i;

function tenta(rotulo: string, b: Uint8Array, fatal: boolean): string | null {
  try { return new TextDecoder(rotulo, { fatal }).decode(b); } catch { return null; }
}

export function decodificar(b: Uint8Array, declarado?: string | null): string {
  if (!b.length) return '';
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return tenta('utf-8', b.subarray(3), false) ?? '';
  const utf8 = tenta('utf-8', b, true);
  if (utf8 !== null) return utf8;
  const d = (declarado ?? '').trim().replace(/_/g, '-');
  if (d && !UTF8.test(d)) { const x = tenta(d, b, true); if (x !== null) return x; }
  return tenta('windows-1252', b, false) ?? tenta('utf-8', b, false) ?? '';
}

/** A codificação de um `Content-Type` ("text/plain; charset=ISO-8859-1"). */
export function charsetDe(contentType: string | null | undefined): string | null {
  const m = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType ?? '');
  return m ? m[1] : null;
}

/** A codificação que o próprio XML declara, lida no começo do arquivo. */
export function charsetDoXml(b: Uint8Array): string | null {
  const cabeca = tenta('latin1', b.subarray(0, 200), false) ?? '';
  const m = /<\?xml[^>]*?encoding=["']([\w.:-]+)["']/i.exec(cabeca);
  return m ? m[1] : null;
}

/** Arquivo `.gz`? (Muito guia XMLTV vem assim.) */
export const ehGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/** Descompacta gzip com o que o navegador já tem. Sem suporte, devolve null. */
export async function descompactar(b: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const s = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  } catch { return null; }
}
