import { deTexto, paraTexto } from './cifra';

/** `io.github.helmutct.tellio://lista?d=…`, que a página do controle abre no celular. */
export function lerConviteDoApp(url: string): string | null {
  const m = /^io\.github\.helmutct\.tellio:\/\/lista\/?\?d=([\w-]+)$/.exec(url);
  if (!m) return null;
  try { return new TextDecoder().decode(deTexto(m[1])); } catch { return null; }
}
export const urlParaOApp = (link: string): string => `io.github.helmutct.tellio://lista?d=${paraTexto(new TextEncoder().encode(link))}`;
