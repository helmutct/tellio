import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Cliente, Falha } from '../../controle/cliente';
import { QUANTOS, IDIOMAS, textosDe } from '../../controle/textos';
import { chaveNova, cifrar, decifrar } from './cifra';
import { lerConviteDoApp, urlParaOApp } from './conviteDoApp';
import { CONVITE_VALE_MS, lerComando, Porteiro, type Celular } from './porteiro';
import { CONVITE, MAXIMO, type Comando, type Resposta } from './protocolo';

function tv(atender: (c: Comando) => Promise<Resposta> = async () => ({ ok: true })) {
  let celulares: Celular[] = [], agora = 1_000_000;
  const atendidos: Comando[] = [], passou: string[] = [];
  const portas = {
    ler: () => celulares, gravar: (c: Celular[]) => { celulares = c; }, agora: () => agora,
    atender: async (c: Comando) => { atendidos.push(c); return atender(c); },
  };
  let porteiro = new Porteiro(portas);
  return {
    atendidos, passou,
    porteiro: () => porteiro,
    reabrir: () => { porteiro = new Porteiro(portas); },
    passar: (ms: number) => { agora += ms; },
    esquecer: () => { celulares = []; },
    enviar: async (corpo: string) => { const r = await porteiro.receber(corpo); passou.push(corpo, r.corpo); return r; },
  };
}
async function pareado(atender?: (c: Comando) => Promise<Resposta>) {
  const t = tv(atender), c = new Cliente(t.enviar);
  await c.parear(t.porteiro().abrirConvite().chave, 'Meu celular');
  return { t, c };
}
const motivo = (m: string) => (e: unknown) => e instanceof Falha && e.motivo === m;

describe('o convite do QR', () => {
  it('entra, e o celular ganha uma chave só dele', async () => {
    const t = tv(), c = new Cliente(t.enviar), qr = t.porteiro().abrirConvite().chave;
    const g = await c.parear(qr, 'Meu celular');
    assert.notEqual(g.chave, qr);
    assert.equal((await c.pedir({ op: 'estado' })).ok, true);
  });
  it('vale para um celular só', async () => {
    const t = tv(), qr = t.porteiro().abrirConvite().chave;
    await new Cliente(t.enviar).parear(qr, 'a');
    await assert.rejects(new Cliente(t.enviar).parear(qr, 'b'), motivo('codigo'));
  });
  it('vence em 10 minutos', async () => {
    const t = tv(), qr = t.porteiro().abrirConvite().chave;
    t.passar(CONVITE_VALE_MS + 1);
    await assert.rejects(new Cliente(t.enviar).parear(qr, 'a'), motivo('codigo'));
  });
  it('um palpite errado não gasta o convite', async () => {
    const t = tv(), qr = t.porteiro().abrirConvite().chave;
    await assert.rejects(new Cliente(t.enviar).parear(chaveNova(), 'x'), motivo('codigo'));
    assert.ok((await new Cliente(t.enviar).parear(qr, 'a')).id);
  });
});

describe('quem escuta a rede', () => {
  it('não vê senha, nem chave, nem o que foi pedido', async () => {
    const { t, c } = await pareado();
    await c.pedir({ op: 'lista', servidor: 'http://painel.test', usuario: 'fulano', senha: 'segredo-123' });
    const tudo = t.passou.join('\n');
    for (const s of ['segredo-123', 'fulano', 'painel.test', 'lista', c.eu!.chave]) assert.ok(!tudo.includes(s), s);
  });
  it('não consegue repetir uma mensagem gravada', async () => {
    const { t, c } = await pareado();
    await c.pedir({ op: 'tecla', tecla: 'ok' });
    const gravada = t.passou[t.passou.length - 2];
    assert.equal((await t.enviar(gravada)).status, 409);
    assert.equal(t.atendidos.length, 1);
  });
  it('nem depois de a TV reabrir', async () => {
    const { t, c } = await pareado();
    await c.pedir({ op: 'tecla', tecla: 'ok' });
    const gravada = t.passou[t.passou.length - 2];
    t.reabrir();
    await t.enviar(gravada);
    assert.equal(t.atendidos.length, 1);
  });
  it('não consegue alterar nem um bit', async () => {
    const { t, c } = await pareado();
    await c.pedir({ op: 'estado' });
    const e = JSON.parse(t.passou[t.passou.length - 2]) as { q: string; c: string };
    const outro = `${e.c.slice(0, 50)}${e.c[50] === 'A' ? 'B' : 'A'}${e.c.slice(51)}`;
    assert.equal((await t.enviar(JSON.stringify({ q: e.q, c: outro }))).status, 403);
    assert.equal(t.atendidos.length, 1);
  });
  it('não usa uma resposta da TV como se fosse um pedido', async () => {
    const { t, c } = await pareado();
    await c.pedir({ op: 'estado' });
    const resposta = t.passou[t.passou.length - 1];
    assert.equal((await t.enviar(JSON.stringify({ q: c.eu!.id, c: resposta }))).status, 403);
  });
  it('o celular recusa a resposta de outro pedido', async () => {
    const { t, c } = await pareado();
    await c.pedir({ op: 'estado' });
    const velha = t.passou[t.passou.length - 1];
    await new Promise((ok) => setTimeout(ok, 3)); // o número é o relógio
    const enganado = new Cliente(async () => ({ status: 200, corpo: velha }), c.eu);
    await assert.rejects(enganado.pedir({ op: 'estado' }), motivo('recusado'));
  });
});

describe('o dia a dia', () => {
  it('a TV reabre e o celular continua sem ler outro QR', async () => {
    const { t, c } = await pareado();
    await c.pedir({ op: 'estado' });
    t.reabrir();
    assert.equal((await c.pedir({ op: 'tecla', tecla: 'cima' })).ok, true);
    assert.deepEqual(t.atendidos[t.atendidos.length - 1], { op: 'tecla', tecla: 'cima' });
  });
  it('celular removido não manda mais nada', async () => {
    const { t, c } = await pareado();
    t.esquecer();
    await assert.rejects(c.pedir({ op: 'estado' }), motivo('codigo'));
  });
  it('toques em rajada chegam todos, na ordem', async () => {
    const { t, c } = await pareado();
    await Promise.all((['cima', 'baixo', 'ok'] as const).map((tecla) => c.pedir({ op: 'tecla', tecla })));
    assert.deepEqual(t.atendidos.map((x) => 'tecla' in x && x.tecla), ['cima', 'baixo', 'ok']);
  });
  it('um erro lá dentro vira resposta, não silêncio', async () => {
    const { c } = await pareado(async () => { throw new Error('x'); });
    assert.deepEqual((await c.pedir({ op: 'estado' })).ok, false);
  });
  it('lixo e mensagem enorme são recusados', async () => {
    const t = tv();
    assert.equal((await t.porteiro().receber('{')).status, 400);
    assert.equal((await t.porteiro().receber('null')).status, 400);
    assert.equal((await t.porteiro().receber('x'.repeat(MAXIMO + 1))).status, 413);
    assert.equal((await t.porteiro().receber(JSON.stringify({ q: 'ninguem', c: 'AAAA' }))).status, 403);
    assert.equal((await t.porteiro().receber(JSON.stringify({ q: CONVITE, c: 'AAAA' }))).status, 410);
  });
  it('só passa comando do protocolo', () => {
    assert.equal(lerComando({ op: 'tecla', tecla: 'desligar' }), null);
    assert.equal(lerComando({ op: 'acao', acao: 'toString' }), null);
    assert.equal(lerComando({ op: '__proto__' }), null);
    assert.equal((lerComando({ op: 'texto', texto: 'a'.repeat(999) }) as { texto: string }).texto.length, 40);
    assert.deepEqual(lerComando({ op: 'parear', nome: '<b>Zé</b>\n' }), { op: 'parear', nome: 'bZéb' });
  });
});

it('o convite que abre o app do celular vai e volta', () => {
  const link = 'http://painel.test:8080/get.php?username=a%26b&password=ç&type=m3u_plus';
  assert.equal(lerConviteDoApp(urlParaOApp(link)), link);
  for (const u of ['io.github.helmutct.tellio://outro?d=AAAA', 'http://lista?d=AAAA', 'io.github.helmutct.tellio://lista?d=a b']) assert.equal(lerConviteDoApp(u), null);
});
it('a mesma mensagem cifrada duas vezes sai diferente', () => {
  const k = chaveNova();
  assert.notEqual(cifrar(k, { a: 1 }), cifrar(k, { a: 1 }));
  assert.deepEqual(decifrar(k, cifrar(k, { a: 'ção' })), { a: 'ção' });
});
it('a página do celular tem todos os textos nos 8 idiomas', () => {
  assert.equal(IDIOMAS.length, 8);
  for (const l of IDIOMAS) { assert.equal(textosDe(l).length, QUANTOS, l); assert.ok(textosDe(l).every(Boolean), l); }
});
