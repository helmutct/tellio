/**
 * O player aprendia só com a vitória, e re-pagava os hops mortos toda vez.
 *
 * O DEFEITO
 * =========
 * `streamPref` persistia o feed que TOCOU (`learnProfile`) e o docstring era
 * explícito: "written only from a PROVEN-good play (never inferred from a
 * failure)". Então um canal cuja cadeia é [direto, hls, proxy] e que só toca no
 * proxy pagava os DOIS hops mortos em TODA sintonia — no Tizen, `probeTimeoutMs`
 * (2s) + `prepareTimeoutMs` (até 13s) cada, antes de chegar ao que funciona.
 *
 * Pior: o perfil só grava 1x por `play()` (`learnedFmt`) e com trava de UMA
 * HORA por chave — então uma sintonia que falha em tudo não aprendia nada, e a
 * seguinte repetia a mesma via-crúcis.
 *
 * A escada de recuperação SABE qual hop falhou no instante em que avança para o
 * próximo. Esse fato era descartado.
 *
 * ⚠️ E A CORREÇÃO ÓBVIA — "grave a falha" — ESTÁ ERRADA SOZINHA.
 * Uma falha não é o mesmo tipo de fato que uma vitória: pode ser a origem em
 * manutenção, a rede ruim naquele minuto, ou o provedor rotacionando a URL.
 * Este repositório já pagou por confundir os dois (um 429 transitório gravado
 * como "esta música não tem letra", permanente). Daí o TTL assimétrico: uma
 * semana para o sucesso, DUAS HORAS para a falha.
 *
 * ⚠️ E O INVARIANTE QUE NÃO PODE CAIR, declarado em `cacheRegistry.ts`:
 * "a cache may only REORDER, SKIP, or BADGE — it must NEVER be able to make
 * content unplayable, only slower".
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// `streamPref` só toca localStorage DENTRO das funções, então um stub simples
// basta — não é preciso um DOM inteiro.
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

const { demotedFeeds, learnFeedFailure, clearFeedFailures, learnProfile, getProfile } =
  await import('./streamPref');

beforeEach(() => { store.clear(); });

test('um feed que falhou é lembrado, para a próxima sintonia não repetir', () => {
  learnFeedFailure('src1:canal', 'direct');
  assert.deepEqual(demotedFeeds('src1:canal'), ['direct'],
    'a falha não foi registrada — a próxima sintonia re-paga o hop morto ' +
    '(probe 2s + prepare até 13s no Tizen)');
});

test('a marca é POR CANAL, nunca global', () => {
  learnFeedFailure('src1:a', 'direct');
  assert.deepEqual(demotedFeeds('src1:b'), [],
    'a falha de um canal contaminou outro — feeds são por canal, e um provedor ' +
    'pode servir cada canal de um jeito');
});

test('vários feeds podem falhar no mesmo canal', () => {
  learnFeedFailure('src1:c', 'direct');
  learnFeedFailure('src1:c', 'hls');
  assert.deepEqual(demotedFeeds('src1:c').sort(), ['direct', 'hls']);
});

test('registrar o MESMO feed duas vezes não duplica', () => {
  learnFeedFailure('src1:d', 'proxy');
  learnFeedFailure('src1:d', 'proxy');
  assert.deepEqual(demotedFeeds('src1:d'), ['proxy']);
});

test('⚠️ um play PROVADO limpa as marcas do canal', () => {
  learnFeedFailure('src1:e', 'direct');
  learnProfile('src1:e', 'proxy', 'HLS');
  assert.deepEqual(demotedFeeds('src1:e'), [],
    'o canal voltou a tocar e as marcas antigas continuaram rebaixando feeds — ' +
    'uma origem que se recuperou ficaria penalizada sem motivo');
});

test('⚠️ a marca EXPIRA — uma falha não é um veredito', () => {
  learnFeedFailure('src1:f', 'direct');
  // Envelhece a marca além do TTL de 2h mexendo no que foi persistido.
  const raw = JSON.parse(store.get('tellio-chanprofile-v2') || '{}');
  for (const k of Object.keys(raw)) {
    if (k.startsWith('!fail:')) raw[k] = raw[k].map((m: { feed: string; at: number }) =>
      ({ ...m, at: Date.now() - 3 * 3600_000 }));
  }
  store.set('tellio-chanprofile-v2', JSON.stringify(raw));

  assert.deepEqual(demotedFeeds('src1:f'), [],
    'a marca de falha sobreviveu ao TTL — uma origem em manutenção viraria um ' +
    'veredito permanente, que é o erro do 429-gravado-como-verdade que este ' +
    'repositório já pagou');
});

test('⚠️ a falha e a vitória têm TTLs DIFERENTES, de propósito', () => {
  learnProfile('src1:g', 'hls', 'HLS');
  learnFeedFailure('src1:g2', 'hls');
  const raw = JSON.parse(store.get('tellio-chanprofile-v2') || '{}');
  // Envelhece TUDO em 3h: além do TTL da falha (2h), muito aquém do da vitória (7d).
  const tresHoras = Date.now() - 3 * 3600_000;
  raw['src1:g'].at = tresHoras;
  for (const k of Object.keys(raw)) {
    if (k.startsWith('!fail:')) raw[k] = raw[k].map((m: { feed: string; at: number }) =>
      ({ ...m, at: tresHoras }));
  }
  store.set('tellio-chanprofile-v2', JSON.stringify(raw));

  assert.equal(demotedFeeds('src1:g2').length, 0, 'a falha deveria ter expirado em 2h');
  assert.ok(getProfile('src1:g'), (
    'a VITÓRIA expirou junto com a falha — um sucesso é um traço estável do ' +
    'canal (uma semana) e uma falha é um estado do momento (duas horas); ' +
    'igualá-los joga fora a informação boa'
  ));
});

test('clearFeedFailures esquece só o canal pedido', () => {
  learnFeedFailure('src1:h', 'direct');
  learnFeedFailure('src1:i', 'direct');
  clearFeedFailures('src1:h');
  assert.deepEqual(demotedFeeds('src1:h'), []);
  assert.deepEqual(demotedFeeds('src1:i'), ['direct']);
});

test('⚠️ as marcas NÃO corrompem o perfil, que divide o mesmo item', () => {
  learnProfile('src1:j', 'proxy', 'HLS');
  learnFeedFailure('src1:j', 'direct');
  const p = getProfile('src1:j');
  assert.equal(p?.feed, 'proxy',
    'gravar uma falha apagou o perfil provado — os dois convivem no mesmo item ' +
    'de localStorage (uma chave a menos para vazar num bump de versão)');
  assert.deepEqual(demotedFeeds('src1:j'), ['direct']);
});

test('localStorage indisponível não derruba nada', () => {
  const real = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceeded'); },
  };
  try {
    learnFeedFailure('src1:k', 'direct');   // não pode levantar
    assert.deepEqual(demotedFeeds('src1:k'), []);
  } finally {
    (globalThis as { localStorage?: unknown }).localStorage = real;
  }
});
