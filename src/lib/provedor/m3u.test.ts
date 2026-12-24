import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Catalogo } from './catalogo';
import { charsetDe, charsetDoXml, decodificar, descompactar, ehGzip } from './charset';
import { ehM3u, guiasDoCabecalho, lerEntradas, lerEpisodio, lerListaM3u, tipoDe } from './m3u';
import { desescapar, horaXmltv, lerXmltv } from './xmltv';
import { gzipSync } from 'node:zlib';

const LISTA = `#EXTM3U url-tvg="http://guia.test/epg.xml.gz, http://guia.test/b.xml" x-tvg-url="http://guia.test/epg.xml.gz"
#EXTINF:-1 tvg-id="globo.br" tvg-logo="http://img.test/g.png" group-title="Abertos",Globo SP
http://p.test/tok/1.ts
#EXTINF:-1 tvg-id="globo.br" group-title="Abertos",Globo SP FHD
http://p.test/tok/2.m3u8
#EXTINF:-1 tvg_logo='http://img.test/n.png' GROUP-TITLE='Notícias',Canal "Sem Código", Notícias
http://p.test/tok/3
#EXTGRP:Esportes
#EXTINF:-1,Esporte 24h
#EXTVLCOPT:http-user-agent=VLC
http://p.test/tok/4.ts
#EXTINF:-1 group-title="Filmes | Ação",Duro de Matar (1988)
http://p.test/vod/duro.mkv
#EXTINF:-1 group-title="Filmes | Ação",Duro de Matar (1988)
http://p.test/vod/duro-2.mp4
#EXTINF:-1 tvg-logo="http://img.test/dark.jpg" group-title="Séries",Dark S01E02 Mentiras
http://p.test/vod/dark-102.mp4
#EXTINF:-1 group-title="Séries",Dark S01 E01
http://p.test/vod/dark-101.mp4
#EXTINF:-1 group-title="Séries",Dark T02 EP01
http://p.test/series/x/y/9.mkv
#EXTINF:-1 group-title="Séries",Dark S01E01 (outra cópia)
http://p.test/vod/dark-101b.mp4
#EXTINF:-1,Linha quebrada sem endereço
#EXTINF:-1 group-title="XXX Adultos",Canal Adulto
http://p.test/tok/9.ts
http://solto.test/sem-extinf.ts
`;

describe('acentos de lista mal codificada', () => {
  const latin1 = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
  it('UTF-8 de verdade fica como está', () => {
    assert.equal(decodificar(new TextEncoder().encode('Crítico ação')), 'Crítico ação');
  });
  it('tira o BOM', () => {
    assert.equal(decodificar(Uint8Array.from([0xef, 0xbb, 0xbf, 0x41])), 'A');
  });
  it('latin-1 que diz ser UTF-8 volta com os acentos (cp1252)', () => {
    assert.equal(decodificar(latin1('Crítico ação'), 'utf-8'), 'Crítico ação');
    // aspas curvas só existem no cp1252
    assert.equal(decodificar(Uint8Array.from([0x93, 0x4f, 0x69, 0x94])), '“Oi”');
  });
  it('respeita uma codificação declarada que não é UTF-8', () => {
    assert.equal(decodificar(latin1('São'), 'ISO-8859-1'), 'São');
  });
  it('lê a codificação do cabeçalho HTTP e do XML', () => {
    assert.equal(charsetDe('text/plain; charset="ISO-8859-1"'), 'ISO-8859-1');
    assert.equal(charsetDe('application/octet-stream'), null);
    assert.equal(charsetDoXml(latin1('<?xml version="1.0" encoding="windows-1252"?><tv>')), 'windows-1252');
  });
  it('descompacta gzip', async () => {
    const g = new Uint8Array(gzipSync(Buffer.from('#EXTM3U\n')));
    assert.ok(ehGzip(g));
    assert.equal(new TextDecoder().decode((await descompactar(g))!), '#EXTM3U\n');
  });
});

describe('a lista M3U', () => {
  it('reconhece o formato', () => {
    assert.ok(ehM3u('\uFEFF#EXTM3U\n'));
    assert.ok(ehM3u('\n#EXTINF:-1,A\nhttp://a'));
    assert.ok(!ehM3u('<html><body>404</body></html>'));
    assert.ok(!ehM3u('{"user_info":{}}'));
  });
  it('acha os guias do cabeçalho, sem repetir', () => {
    assert.deepEqual(guiasDoCabecalho(LISTA), ['http://guia.test/epg.xml.gz', 'http://guia.test/b.xml']);
    assert.deepEqual(guiasDoCabecalho('#EXTM3U\n'), []);
  });
  it('acha o guia numa segunda linha #EXTM3U, depois de uma de crédito', () => {
    const lista = '#EXTM3U @autor https://credito.test/lista\n#EXTM3U url-tvg="https://guia.test/TV.xml.gz"\n'
      + '#EXTINF:-1 tvg-id="Canal1.TV" group-title="Gerais",Canal 1\nhttps://p.test/c1.m3u8\n';
    assert.deepEqual(guiasDoCabecalho(lista), ['https://guia.test/TV.xml.gz'], 'o guia da segunda linha do cabeçalho ficou de fora');
    // Depois da primeira entrada já não é cabeçalho.
    assert.deepEqual(guiasDoCabecalho('#EXTM3U\n#EXTINF:-1,A\nhttp://p.test/a\n#EXTM3U url-tvg="http://g.test/x.xml"\n'), []);
  });
  it('lê atributos com aspas simples, sublinhado, maiúsculas e vírgula no nome', () => {
    const e = [...lerEntradas(LISTA)];
    const sem = e.find((x) => x.url.endsWith('/3'))!;
    assert.equal(sem.nome, 'Canal "Sem Código", Notícias', 'o nome é tudo depois da primeira vírgula fora de aspas');
    assert.equal(sem.logo, 'http://img.test/n.png');
    assert.equal(sem.grupo, 'Notícias');
    assert.equal(e.find((x) => x.url.endsWith('/4.ts'))!.grupo, 'Esportes', '#EXTGRP numa linha à parte');
  });
  it('ignora linha sem #EXTINF e #EXTINF sem endereço', () => {
    const e = [...lerEntradas(LISTA)];
    assert.ok(!e.some((x) => x.url.includes('solto.test')));
    assert.ok(!e.some((x) => x.nome.startsWith('Linha quebrada')));
  });
  it('separa canal, filme e episódio', () => {
    const t = (url: string, nome = 'X') => tipoDe({ nome, url, logo: null, grupo: '', tvgId: '', pais: null, idioma: null });
    assert.equal(t('http://p.test/a/1.ts'), 'live');
    assert.equal(t('http://p.test/a/1.m3u8'), 'live');
    assert.equal(t('http://p.test/a/1'), 'live');
    assert.equal(t('http://p.test/f.mkv'), 'movie');
    assert.equal(t('http://p.test/f.MP4?token=1'), 'movie');
    assert.equal(t('http://p.test/movie/u/s/1.mp4'), 'movie');
    assert.equal(t('http://p.test/f.mp4', 'Dark S01E01'), 'episode');
    assert.equal(t('http://p.test/series/u/s/9.mkv', 'Dark S02E01'), 'episode');
  });
  it('lê o número do episódio nos formatos comuns', () => {
    assert.deepEqual(lerEpisodio('Dark S01E02 Mentiras'), { serie: 'Dark', t: 1, e: 2, titulo: 'Mentiras' });
    assert.deepEqual(lerEpisodio('The Office (US) - S3 E14'), { serie: 'The Office (US)', t: 3, e: 14, titulo: '' });
    assert.deepEqual(lerEpisodio('La Casa de Papel T02 EP05'), { serie: 'La Casa de Papel', t: 2, e: 5, titulo: '' });
    assert.deepEqual(lerEpisodio('Friends 1x03'), { serie: 'Friends', t: 1, e: 3, titulo: '' });
    assert.equal(lerEpisodio('Duro de Matar (1988)'), null);
    assert.equal(lerEpisodio('S01E01'), null, 'sem nome de série não vira série');
  });

  const l = lerListaM3u(LISTA, 'm1');
  it('junta o mesmo canal e guarda a cópia como reserva', () => {
    const globo = l.canais.filter((c) => c.epg_id === 'globo.br');
    assert.equal(globo.length, 1);
    assert.deepEqual(l.aoVivo[globo[0].tvg_id], ['http://p.test/tok/1.ts', 'http://p.test/tok/2.m3u8']);
  });
  it('nenhum endereço vai para o canal nem para o filme', () => {
    const texto = JSON.stringify([l.canais, l.filmes, l.series, l.episodios]);
    assert.ok(!texto.includes('p.test'), 'o endereço leva o token: só no mapa à parte');
  });
  it('canal sem código ganha código pelo nome quando a lista tem guia', () => {
    assert.equal(l.canais.find((c) => c.name === 'Esporte 24h')!.epg_id, 'nome:esporte 24h');
    assert.equal(lerListaM3u('#EXTM3U\n#EXTINF:-1,A\nhttp://p.test/1.ts\n', 'm').canais[0].epg_id, null);
  });
  it('marca o canal adulto pelo grupo', () => {
    assert.equal(l.canais.find((c) => c.name === 'Canal Adulto')!.is_adult, true);
  });
  it('filmes vão para o catálogo, com ano, extensão e categoria', () => {
    assert.equal(l.filmes.itens.length, 2);
    const f = l.filmes.itens[0];
    assert.equal(f.ano, '1988');
    assert.equal(f.ext, 'mkv');
    assert.deepEqual(l.filmes.cats.map((c) => c.name), ['Filmes | Ação']);
    assert.notEqual(l.filmes.itens[0].id, l.filmes.itens[1].id, 'mesmo nome, ids diferentes');
    assert.equal(l.vod[f.id], 'http://p.test/vod/duro.mkv');
  });
  it('episódios viram uma série com temporadas em ordem, sem cópia repetida', () => {
    assert.equal(l.series.itens.length, 1);
    const s = l.series.itens[0];
    assert.equal(s.nome, 'Dark');
    assert.equal(s.capa, 'http://img.test/dark.jpg');
    const eps = l.episodios[s.id];
    assert.deepEqual(eps.map((e) => [e.season, e.episode]), [[1, 1], [1, 2], [2, 1]]);
    assert.equal(eps[1].title, 'Mentiras');
    assert.equal(l.vod[eps[0].episode_id], 'http://p.test/vod/dark-101.mp4');
  });
  it('os ids não mudam de uma leitura para outra (favoritos e "continuar" dependem disso)', () => {
    const de_novo = lerListaM3u(LISTA, 'm1');
    assert.deepEqual(de_novo.canais.map((c) => c.tvg_id), l.canais.map((c) => c.tvg_id));
    assert.deepEqual(de_novo.filmes.itens.map((c) => c.id), l.filmes.itens.map((c) => c.id));
  });
  it('não é painel Xtream quando os endereços não são', () => {
    assert.equal(l.xtream, null);
  });
  it('reconhece um painel Xtream pelos endereços', () => {
    const x = lerListaM3u(`#EXTM3U
#EXTINF:-1,A
http://painel.test:8080/live/joao/s3nha/1.ts
#EXTINF:-1,B
http://painel.test:8080/live/joao/s3nha/2.ts
#EXTINF:-1,Filme
http://painel.test:8080/movie/joao/s3nha/7.mp4
`, 'm2');
    assert.deepEqual(x.xtream, { base: 'http://painel.test:8080', usuario: 'joao', senha: 's3nha' });
  });
  it('uma lista grande não demora', () => {
    const linhas = ['#EXTM3U'];
    for (let i = 0; i < 60_000; i++) linhas.push(`#EXTINF:-1 tvg-id="c${i % 5000}" group-title="G${i % 40}",Canal ${i}`, `http://p.test/t/${i}.ts`);
    for (let i = 0; i < 40_000; i++) linhas.push(`#EXTINF:-1 group-title="Filmes",Filme ${i} (20${10 + (i % 15)})`, `http://p.test/f/${i}.mp4`);
    const t0 = performance.now();
    const g = lerListaM3u(linhas.join('\n'), 'm3');
    const ms = performance.now() - t0;
    assert.equal(g.canais.length, 5000);
    assert.equal(g.filmes.itens.length, 40_000);
    assert.ok(ms < 3000, `${ms} ms`);
  });
});

describe('o catálogo de uma lista sem datas', () => {
  it('não inventa "adicionados recentemente"', () => {
    const itens = Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, nome: `Filme ${i}`, capa: null, cat: 'g1', ext: 'mp4', em: 0, nota: 0, ano: null, adulto: false }));
    const c = new Catalogo({ movie: { cats: [{ category_id: 'g1', name: 'Filmes' }], itens }, series: { cats: [], itens: [] } });
    const f = c.fileiras(null);
    assert.ok(!f.some((x) => x.chave === 'recent'));
    assert.ok(f.some((x) => x.chave === 'cat:movie:g1'));
  });
});

describe('o guia XMLTV', () => {
  it('lê hora com e sem fuso', () => {
    assert.equal(horaXmltv('20261221150000 +0100'), Date.UTC(2026, 11, 21, 14) / 1000);
    assert.equal(horaXmltv('20261221150000 -0300'), Date.UTC(2026, 11, 21, 18) / 1000);
    assert.equal(horaXmltv('202612211500'), Date.UTC(2026, 11, 21, 15) / 1000);
    assert.equal(horaXmltv('ontem'), null);
  });
  it('desfaz entidades e CDATA', () => {
    assert.equal(desescapar('Tom &amp; Jerry &#233; &#xe9; &lt;3'), 'Tom & Jerry é é <3');
    assert.equal(desescapar('<![CDATA[A & B]]>'), 'A & B');
  });
  const base = Date.UTC(2026, 11, 21, 12) / 1000;
  const h = (s: number) => new Date((base + s) * 1000).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
  const XML = `<?xml version="1.0"?><tv>
<channel id="globo.br"><display-name>Globo</display-name></channel>
<channel id="esp.24"><display-name lang="pt">Esporte 24h</display-name></channel>
<programme start="${h(0)}" stop="${h(3600)}" channel="globo.br"><title lang="pt">Jornal &amp; Cia</title><desc>Notícias</desc><category>News</category></programme>
<programme start="${h(-7200)}" stop="${h(-3600)}" channel="globo.br"><title>Velho</title></programme>
<programme start="${h(3600)}" stop="${h(7200)}" channel="esp.24"><title>Futebol</title></programme>
<programme start="${h(0)}" stop="${h(3600)}" channel="outro"><title>Fora da lista</title></programme>
<programme start="${h(0)}" stop="${h(0)}" channel="globo.br"><title>Sem duração</title></programme>
</tv>`;
  it('guarda só os canais da lista, na janela, casando por código ou por nome', () => {
    const g = lerXmltv(XML, [{ epg: 'globo.br', nome: 'Globo SP' }, { epg: null, nome: 'Esporte 24h' }], base - 1800, base + 86_400);
    assert.deepEqual([...g.keys()].sort(), ['globo.br', 'nome:esporte 24h']);
    const j = g.get('globo.br')!;
    assert.deepEqual(j.map((p) => p.title), ['Jornal & Cia']);
    assert.equal(j[0].description, 'Notícias');
    assert.equal(j[0].category, 'News');
    assert.equal(j[0].start_epoch, base);
    assert.equal(g.get('nome:esporte 24h')![0].title, 'Futebol');
  });
});

describe('o que a pessoa cola', async () => {
  const { montarCredencial, idDaListaM3u, ListaInvalida } = await import('./fonte');
  it('link de painel vira conta Xtream, guardando o link para tentar como M3U', () => {
    assert.deepEqual(montarCredencial({ link: 'http://p.test:8080/get.php?username=u&password=s&type=m3u_plus' }),
      { base: 'http://p.test:8080', usuario: 'u', senha: 's', link: 'http://p.test:8080/get.php?username=u&password=s&type=m3u_plus' });
  });
  it('qualquer outro endereço http vira lista M3U', () => {
    assert.deepEqual(montarCredencial({ link: ' https://iptv-org.github.io/iptv/countries/br.m3u ' }), { m3u: 'https://iptv-org.github.io/iptv/countries/br.m3u' });
  });
  it('os três campos continuam valendo, e texto solto é recusado', () => {
    assert.deepEqual(montarCredencial({ servidor: 'p.test:8080', usuario: 'u', senha: 's' }), { base: 'http://p.test:8080', usuario: 'u', senha: 's' });
    assert.throws(() => montarCredencial({ link: 'minha lista' }), ListaInvalida);
    assert.throws(() => montarCredencial({ link: 'ftp://p.test/l.m3u' }), ListaInvalida);
  });
  it('a identidade da lista M3U não é a de uma conta Xtream', () => {
    assert.match(idDaListaM3u('http://p.test/l.m3u'), /^m[0-9a-f]{16}$/);
    assert.equal(idDaListaM3u(' http://p.test/l.m3u '), idDaListaM3u('http://p.test/l.m3u'));
  });
});
