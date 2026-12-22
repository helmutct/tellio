/**
 * Nome de país e de língua no idioma do app: o TMDB manda os países em inglês
 * ("United States") e a língua em código ("en"), e o app aparecia em espanhol com
 * "United States · EN". `Intl.DisplayNames` traduz; numa WebView antiga (Tizen)
 * que não o tem, fica o que veio.
 */
const cache = new Map<string, Intl.DisplayNames | null>();

function nomes(idioma: string, tipo: 'region' | 'language'): Intl.DisplayNames | null {
  const k = `${idioma}:${tipo}`;
  if (!cache.has(k)) {
    let d: Intl.DisplayNames | null = null;
    try { d = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([idioma], { type: tipo }) : null; } catch { d = null; }
    cache.set(k, d);
  }
  return cache.get(k)!;
}

const maiuscula = (s: string, idioma: string) => s.charAt(0).toLocaleUpperCase(idioma) + s.slice(1);

export function nomeDoPais(codigo: string, idioma: string, reserva?: string | null): string {
  const c = codigo.trim().toUpperCase();
  try { const n = nomes(idioma, 'region')?.of(c); if (n && n !== c) return n; } catch { /* código que o Intl não aceita */ }
  return reserva || c;
}

export function nomeDaLingua(codigo: string, idioma: string): string {
  const c = codigo.trim().toLowerCase();
  try { const n = nomes(idioma, 'language')?.of(c); if (n && n !== c) return maiuscula(n, idioma); } catch { /* idem */ }
  return c.toUpperCase();
}
