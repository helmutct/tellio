/**
 * A classificação etária de um filme, série ou programa: o rótulo do país, a idade
 * mínima que ele quer dizer, e a cor do selo.
 *
 * AS CORES SÃO AS DA CLASSIND, o sistema brasileiro, que é o único dos países do
 * app com cor oficial. O Guia Prático de Audiovisual do Ministério da Justiça
 * (edição 2025, seção H) fixa: quadrado de cantos arredondados, cores que "não
 * podem ser alteradas nem ter variações de tom", e (seção L) que em VOD e IPTV o
 * símbolo é obrigatório na própria tela de seleção do título, com borda branca.
 *
 *   L verde · 6 rosa · 10 azul · 12 amarelo · 14 laranja · 16 vermelho · 18 preto
 *
 * Os outros países do app (EUA, Espanha, Alemanha, França, Índia, Japão, Coreia)
 * não têm cor oficial. Lá o selo usa a mesma escala pela IDADE MÍNIMA que o rótulo
 * quer dizer — verde para todos, vermelho/preto para adulto —, que é a leitura
 * que qualquer pessoa faz de um semáforo. O TEXTO é sempre o do país ("PG-13",
 * "TP", "U/A 13+"): a cor reforça, nunca substitui (WCAG 1.4.1).
 *
 * ⚠️ A MESMA LETRA MUDA DE SENTIDO ENTRE PAÍSES. "A" é "apta para todos" na
 * Espanha e "só adultos" na Índia; "U" é livre no Reino Unido e na Índia. Por isso
 * a leitura é por país, o mesmo país em que o TMDB foi consultado
 * (`regionForLocale`). Sem tabela para o país, só um número explícito vale
 * ("+16", "M/16"); uma letra solta fica neutra, sem cor, em vez de chutada.
 *
 * As tabelas vêm de `/certification/{movie,tv}/list` do TMDB (consultado em
 * 2026-12-22), que é de onde saem os rótulos que o app recebe.
 */

/** As faixas da ClassInd, com a cor oficial (RGB do guia, em hex). */
export const CORES_CLASSIND = {
  livre: '#00A651', // RGB 0;166;81
  6: '#E43493', // RGB 228;52;147 (faixa nova, guia de 2025)
  10: '#0095DA', // RGB 0;149;218
  12: '#FBC115', // RGB 251;193;21
  14: '#F58220', // RGB 245;130;32
  16: '#EC1D25', // RGB 236;29;37
  18: '#000000', // RGB 0;0;0 (preto calçado)
} as const;

const TODOS = 0;

/** Rótulo do país → idade mínima. `null` = sem classificação ("NR", "Exempt"). */
const POR_PAIS: Record<string, Record<string, number | null>> = {
  BR: { L: TODOS, AL: TODOS, LIVRE: TODOS },
  ES: { A: TODOS, AI: TODOS, APTA: TODOS, TP: TODOS, ERI: TODOS, '7I': 7, X: 18, NR: null },
  US: {
    G: TODOS, PG: 10, 'PG-13': 13, R: 17, 'NC-17': 18, NR: null,
    'TV-Y': TODOS, 'TV-G': TODOS, 'TV-Y7': 7, 'TV-Y7-FV': 7, 'TV-PG': 10, 'TV-14': 14, 'TV-MA': 17,
  },
  DE: {},
  FR: { TP: TODOS, U: TODOS, NR: null },
  IN: { U: TODOS, 'U/A 7+': 7, UA: 12, 'U/A': 12, 'U/A 13+': 13, 'U/A 16+': 16, A: 18, S: 18 },
  JP: { G: TODOS, PG12: 12, 'R15+': 15, 'R18+': 18 },
  KR: { ALL: TODOS, EXEMPT: null, 'RESTRICTED SCREENING': 19 },
};

export interface Classificacao {
  /** O rótulo como o país escreve, para mostrar. */
  rotulo: string;
  /** Idade mínima; `null` quando o rótulo não diz (fica neutro, sem cor). */
  idade: number | null;
  /** A cor do selo; `null` = neutro. */
  cor: string | null;
}

/** A faixa ClassInd de uma idade mínima: a maior faixa que não passa dela. */
export function corDaIdade(idade: number): string {
  if (idade >= 18) return CORES_CLASSIND[18];
  if (idade >= 16) return CORES_CLASSIND[16];
  if (idade >= 14) return CORES_CLASSIND[14];
  if (idade >= 12) return CORES_CLASSIND[12];
  if (idade >= 10) return CORES_CLASSIND[10];
  if (idade >= 1) return CORES_CLASSIND[6];
  return CORES_CLASSIND.livre;
}

export function idadeMinima(rotulo: string, regiao: string): number | null {
  const r = rotulo.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!r) return null;
  const tabela = POR_PAIS[regiao.toUpperCase()];
  if (tabela && r in tabela) return tabela[r];
  // A autoclassificação brasileira põe "A" antes da faixa ("A16"): é a mesma faixa.
  const semA = regiao.toUpperCase() === 'BR' ? r.replace(/^A(?=\d|L$)/, '') : r;
  if (tabela && semA in tabela) return tabela[semA];
  // Um número explícito vale em qualquer país: "16", "+16", "16+", "M/16", "SAM 13", "B-15".
  const n = semA.match(/\d{1,2}/);
  return n ? Number(n[0]) : null;
}

export function lerClassificacao(rotulo: string | null | undefined, regiao: string): Classificacao | null {
  const texto = (rotulo ?? '').trim();
  if (!texto) return null;
  const idade = idadeMinima(texto, regiao);
  return { rotulo: texto, idade, cor: idade == null ? null : corDaIdade(idade) };
}

/**
 * DESCRITORES DE CONTEÚDO ("violência, drogas, nudez"), o que o Netflix mostra ao
 * lado do selo. O TMDB os manda em inglês e quase só para dois países (medido em
 * 2026-12-22, 600 títulos populares): Brasil (ClassInd, ~1 em 5 filmes) e Alemanha
 * (FSK, ~2 em 5). Espanha, França, Índia, Japão e Coreia: nenhum; EUA: 4 em 600.
 * Por isso só se traduz para a língua do próprio país — e só se mostra quando a
 * classificação É do país do app (um "V" americano numa tela em espanhol não ajuda).
 *
 * Brasil: os termos oficiais do guia da ClassInd (2025, lista E.1–E.21), com as
 * equivalências que o guia manda aplicar aos termos antigos ("Conteúdo impactante"
 * virou "Violência"). Alemanha: os termos da FSK. EUA: as letras da TV Parental
 * Guidelines por extenso.
 */
const DESCRITORES: Record<string, Record<string, string>> = {
  BR: {
    'violence': 'Violência', 'extreme violence': 'Violência extrema', 'fantasy violence': 'Violência fantasiosa',
    'sexual violence': 'Violência sexual', 'domestic violence': 'Violência doméstica',
    'violence against vulnerable': 'Violência contra vulnerável', 'violence against the vulnerable': 'Violência contra vulnerável',
    'shocking content': 'Violência', 'inappropriate language': 'Linguagem imprópria',
    'legal drugs': 'Drogas lícitas', 'illegal drugs': 'Drogas ilícitas', 'illicit drugs': 'Drogas ilícitas', 'drugs': 'Drogas',
    'sexual content': 'Conteúdo sexual', 'sex': 'Conteúdo sexual', 'nudity': 'Nudez', 'explicit sex': 'Sexo explícito',
    'sensitive themes': 'Temas sensíveis', 'fear': 'Medo', 'criminal acts': 'Atos criminosos',
    'self-harm or suicide': 'Autoagressão ou suicídio', 'self-harm': 'Autoagressão ou suicídio', 'suicide': 'Autoagressão ou suicídio',
    'gambling': 'Apostas ou jogos de azar', 'stigma or prejudice': 'Estigma ou preconceito', 'prejudice': 'Estigma ou preconceito',
    'discrimination': 'Estigma ou preconceito', 'medical procedures': 'Procedimentos médicos', 'aesthetic disorders': 'Transtornos estéticos',
  },
  DE: {
    'violence': 'Gewalt', 'threat': 'Bedrohung', 'injury': 'Verletzung', 'stressful scenes': 'Belastende Szenen',
    'language': 'Sprache', 'self-harm': 'Selbstschädigung', 'sexuality': 'Sexualität', 'sexual violence': 'Sexualisierte Gewalt',
    'discrimination': 'Diskriminierung', 'drugs': 'Drogen', 'drug use': 'Drogenkonsum',
  },
  US: {
    d: 'Suggestive dialogue', l: 'Coarse language', s: 'Sexual situations', v: 'Violence', fv: 'Fantasy violence',
  },
};

/** No máximo quatro, como na ClassInd: a lista é um aviso, não um inventário. */
const MAX_DESCRITORES = 4;

export function descritoresLegiveis(descritores: string[] | null | undefined, pais: string | null | undefined, regiaoDoApp: string): string[] {
  const p = (pais || regiaoDoApp).toUpperCase();
  if (p !== regiaoDoApp.toUpperCase() || !descritores?.length) return [];
  const mapa = DESCRITORES[p] ?? {};
  const saida: string[] = [];
  for (const d of descritores) {
    const t = mapa[d.trim().toLowerCase()] ?? d.trim();
    if (t && !saida.includes(t)) saida.push(t);
  }
  return saida.slice(0, MAX_DESCRITORES);
}
