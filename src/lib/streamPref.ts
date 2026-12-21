/**
 * Per-channel learned PLAY PROFILE — a device-local note of HOW a channel actually
 * played last time (which feed won, and its streaming type), so the player can open
 * the proven thing on the FIRST tune instead of re-discovering it. This generalizes
 * the old "prefers HLS" flag into a structured profile covering direct / HLS / proxy.
 *
 * Why it makes the player AND the preview faster + more reliable, for free:
 *  - The fallback chain is normally [direct, ...alts, proxy]. A channel that only plays
 *    on its HLS variant or only through the proxy used to pay a doomed direct attempt
 *    first (a ~200ms blocking open + fail) every single tune. With a profile, play()
 *    reorders the chain so the proven feed is first — one correct open.
 *  - The windowed PREVIEW calls the same play(), so it inherits the reorder: it opens
 *    the proven feed in its single light open, so far more channels preview without any
 *    extra open (the thing that hangs the panel). No profile → unchanged single-shot.
 *
 * Safe by construction: the profile ONLY REORDERS a chain that still contains every
 * feed (nothing becomes unplayable), it's written only from a PROVEN-good play (never
 * inferred from a failure), a week-long TTL re-discovers drift, and it is device-local
 * and never synced — feed/codec health is a per-TV-per-network trait. Keyed by the
 * player's envelope id (`${sourceId}:${tvgId|name}`).
 */
const LS_KEY = 'tellio-chanprofile-v2';
const TTL_MS = 7 * 24 * 3600_000;   // a week — feed/format is a stable trait
const WRITE_THROTTLE_MS = 3600_000; // don't rewrite the same key more than hourly

//: Quanto vale a memória de um feed que FALHOU — deliberadamente MUITO mais
//: curta que o `TTL_MS` de uma vitória.
//:
//: ⚠️ UM SUCESSO E UMA FALHA NÃO SÃO O MESMO TIPO DE FATO. Que um feed tocou é
//: um traço estável do canal (daí uma semana). Que um feed falhou pode ser uma
//: origem em manutenção, a rede ruim naquele minuto, ou o provedor rotacionando
//: a URL — nada disso é sobre o canal.
//:
//: Este repositório já pagou por confundir os dois: um 429 transitório foi
//: depositado como "esta música não tem letra", e a resposta errada ficou
//: gravada para sempre. Duas horas evitam o re-teste imediato do mesmo hop morto
//: sem transformar um blip num veredito — é o mesmo prazo que
//: `playFailures.ts` já dá às classes `connection`/`timeout`, as mais
//: transitórias.
const FAIL_TTL_MS = 2 * 3600_000;

export type FeedKind = 'direct' | 'hls' | 'proxy';
export type ChannelProfile = { feed: FeedKind; type: 'HLS' | 'DASH' | null; at: number };
type Store = Record<string, ChannelProfile>;
//: Feeds que falharam neste canal. ⚠️ NUNCA remove um feed da cadeia — só o
//: empurra para o fim, honrando o invariante do `cacheRegistry`: "a cache may
//: only REORDER, SKIP, or BADGE — it must NEVER be able to make content
//: unplayable, only slower".
//:
//: ⚠️ POR QUE NÃO REUSAR `playFailures.ts`: aquele store guarda CANAL → classe
//: de erro, e alimenta o selo "não tocou" na UI. Ele não sabe QUAL FEED falhou,
//: que é exatamente o que a cadeia precisa para não repetir o hop morto. São
//: perguntas diferentes sobre o mesmo evento; misturá-las faria o selo da UI
//: mudar de significado.
type FailStore = Record<string, { feed: FeedKind; at: number }[]>;

function load(): Store {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') as Store; } catch { return {}; }
}
function save(m: Store): void {
  try { localStorage.setItem(LS_KEY, JSON.stringify(m)); } catch { /* quota — ignore */ }
}

/** The proven play profile for this channel (feed + streaming type), or null if we
 *  have no recent proof. TTL-pruned so a stale entry re-discovers the live feed. */
export function getProfile(channelKey: string): ChannelProfile | null {
  if (!channelKey) return null;
  const m = load();
  const p = m[channelKey];
  if (!p) return null;
  if (Date.now() - p.at > TTL_MS) { delete m[channelKey]; save(m); return null; }
  return p;
}

/** Remember the feed + streaming type that just PLAYED this channel. Throttled (hourly
 *  per key) + TTL-pruned. Only ever called from a successful play — never a failure. */
export function learnProfile(channelKey: string, feed: FeedKind, type: 'HLS' | 'DASH' | null): void {
  if (!channelKey) return;
  const m = load();
  const now = Date.now();
  const prev = m[channelKey];
  // Re-write only if the profile CHANGED or the throttle window elapsed (so confirming
  // the same feed repeatedly is cheap, but a genuine feed change is recorded promptly).
  if (prev && prev.feed === feed && prev.type === type && now - prev.at < WRITE_THROTTLE_MS) return;
  for (const k of Object.keys(m)) if (now - m[k].at > TTL_MS) delete m[k]; // prune while here
  m[channelKey] = { feed, type, at: now };
  save(m);
  // Um feed que ACABOU de tocar não pode continuar rebaixado.
  clearFeedFailures(channelKey);
}


// --- Feeds que falharam — a outra metade da lição ----------------------------
//
// ⚠️ O QUE ESTE BLOCO CONSERTA. Até aqui o módulo aprendia SÓ com a vitória —
// o próprio docstring dizia "written only from a PROVEN-good play (never
// inferred from a failure)". Então um canal cuja cadeia é [direto, hls, proxy]
// e que só toca no proxy pagava os DOIS hops mortos toda vez, até o dia em que
// finalmente tocasse e gravasse o perfil. E o perfil só grava 1x por `play()`,
// com trava de uma hora — então uma sintonia que falha em tudo não aprende nada.
//
// Registrar a falha fecha a metade que faltava: a próxima sintonia já começa
// pelo que não se provou morto.

//: A chave das falhas mora no MESMO item de localStorage do perfil, sob um
//: prefixo — de propósito. O `cacheRegistry` existe porque chaves espalhadas
//: acumulavam lixo e estouravam a cota minúscula da TV, e numa cota cheia TODA
//: escrita vira no-op silencioso. Uma chave a menos é uma chave a menos para
//: alguém esquecer de limpar num bump de versão.
const FAIL_PREFIX = '!fail:';

function loadFails(): FailStore {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || '{}') as Record<string, unknown>;
    const out: FailStore = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k.startsWith(FAIL_PREFIX) && Array.isArray(v)) out[k.slice(FAIL_PREFIX.length)] = v as FailStore[string];
    }
    return out;
  } catch { return {}; }
}

function saveFails(f: FailStore): void {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || '{}') as Record<string, unknown>;
    for (const k of Object.keys(raw)) if (k.startsWith(FAIL_PREFIX)) delete raw[k];
    for (const [k, v] of Object.entries(f)) if (v.length) raw[FAIL_PREFIX + k] = v;
    localStorage.setItem(LS_KEY, JSON.stringify(raw));
  } catch { /* quota — ignore, exactly like save() */ }
}

/** Os feeds que falharam neste canal recentemente (marcas vencidas são podadas).
 *  Usado para REBAIXAR — nunca para remover. */
export function demotedFeeds(channelKey: string): FeedKind[] {
  if (!channelKey) return [];
  const all = loadFails();
  const marks = all[channelKey];
  if (!marks || !marks.length) return [];
  const now = Date.now();
  const vivas = marks.filter((mk) => now - mk.at <= FAIL_TTL_MS);
  if (vivas.length !== marks.length) {
    if (vivas.length) all[channelKey] = vivas; else delete all[channelKey];
    saveFails(all);
  }
  return vivas.map((mk) => mk.feed);
}

/** Registra que ESTE feed não tocou este canal agora. Chamado da escada de
 *  recuperação, que já tem o fato em mãos e hoje o joga fora. */
export function learnFeedFailure(channelKey: string, feed: FeedKind): void {
  if (!channelKey) return;
  const all = loadFails();
  const now = Date.now();
  // Poda global enquanto estamos aqui — mesma disciplina do `learnProfile`.
  for (const k of Object.keys(all)) {
    const vivas = all[k].filter((mk) => now - mk.at <= FAIL_TTL_MS);
    if (vivas.length) all[k] = vivas; else delete all[k];
  }
  const marks = all[channelKey] ?? [];
  all[channelKey] = [...marks.filter((mk) => mk.feed !== feed), { feed, at: now }];
  saveFails(all);
}

/** Esquece as falhas deste canal — chamado de um play provado. */
export function clearFeedFailures(channelKey: string): void {
  if (!channelKey) return;
  const all = loadFails();
  if (!all[channelKey]) return;
  delete all[channelKey];
  saveFails(all);
}
