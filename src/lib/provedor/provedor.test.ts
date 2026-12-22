import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { genreFromGroup } from '../genres';
import { Catalogo, type Dados } from './catalogo';
import { comLimite } from './rede';
import { chaveDaObra, limparTitulo, rotuloDaVersao } from './titulos';
import { acharChave } from './chaveTmdb';
import { capaDoTmdb, chaveValida, escolher, idiomasDaBusca, juntarNomes, montarFicha } from './tmdb';
import { lerCanais, lerCategorias, lerConta, lerFilme, lerGuia, lerItens, lerLink, lerSerie, lerServidor, urlApi, urlCanal, urlReplay } from './xtream';

const C = { base: 'http://painel.test:8080', usuario: 'a/b', senha: 'c d' };

describe('o link da lista', () => {
  it('reconhece os formatos que os provedores mandam', () => {
    const quer = { base: 'http://p.test:8080', usuario: 'u', senha: 's' };
    for (const l of ['http://p.test:8080/get.php?username=u&password=s&type=m3u_plus&output=ts', ' http://p.test:8080/u/s/123 ',
      'http://p.test:8080/live/u/s/123.ts', 'http://p.test:8080/movie/u/s/9.mp4', 'http://p.test:8080/series/u/s/9.mkv']) assert.deepEqual(lerLink(l), quer, l);
  });
  it('recusa o que não é lista', () => {
    for (const l of ['', 'oi', 'ftp://p.test/u/s/1', 'https://p.test/', 'https://p.test/a/b/pagina', 'javascript:alert(1)']) assert.equal(lerLink(l), null, l);
  });
  it('completa o endereço digitado', () => {
    assert.equal(lerServidor('p.test:8080/'), 'http://p.test:8080');
    assert.equal(lerServidor('HTTPS://P.test/x'), 'https://p.test');
    assert.equal(lerServidor('file:///etc'), null);
  });
  it('escapa usuário e senha nos endereços', () => {
    assert.equal(urlCanal(C, '7', 'ts'), 'http://painel.test:8080/live/a%2Fb/c%20d/7.ts');
    assert.ok(urlApi(C, 'get_series_info', { series_id: '1&x=2' }).endsWith('series_id=1%26x%3D2'));
  });
  it('o replay usa a hora do servidor', () => {
    assert.ok(urlReplay(C, '7', 1_765_800_000, 60, 'America/Sao_Paulo').endsWith('/60/2025-12-15:09-00/7.ts'));
    assert.ok(urlReplay(C, '7', 1_765_800_000, 60, 'Fuso/Inventado').endsWith('/60/2025-12-15:12-00/7.ts'));
  });
});

describe('respostas tortas do painel', () => {
  it('a conta', () => {
    assert.equal(lerConta({ user_info: { auth: '1', status: 'Active', exp_date: '1798000000', max_connections: '1' } }).estado, 'ok');
    assert.equal(lerConta({ user_info: { auth: 1, status: 'Expired' } }).estado, 'inativa');
    assert.equal(lerConta({ user_info: { auth: 0 } }).estado, 'recusada');
    for (const x of [null, [], '', { a: 1 }]) assert.equal(lerConta(x).estado, 'nao-e-painel');
  });
  it('canais: número vira texto, repetido sai, sem nome não quebra', () => {
    const cats = lerCategorias([{ category_id: 1, category_name: 'ESPORTES ' }, null, 'x']);
    const c = lerCanais([{ stream_id: 5, name: 'A', category_id: '1' }, { stream_id: '5', name: 'B' }, {}, null, { stream_id: 6 }], cats, 'f');
    assert.deepEqual(c.map((x) => [x.tvg_id, x.name, x.group]), [['5', 'A', 'ESPORTES'], ['6', '6', '']]);
    for (const x of [{}, null, '']) assert.deepEqual(lerCanais(x, [], 'f'), []);
  });
  it('a cópia H265 vira reserva, e sozinha fica', () => {
    const c = lerCanais([{ stream_id: 1, name: 'GLOBO SP' }, { stream_id: 2, name: 'GLOBO SP H265' }, { stream_id: 3, name: 'SBT H265' }], [], 'f');
    assert.deepEqual(c.map((x) => [x.tvg_id, x.reservas]), [['1', ['2']], ['3', undefined]]);
  });
  it('episódios em mapa, em lista e em lista por temporada dão no mesmo', () => {
    const e = (id: number, n: number, s: number) => ({ id, episode_num: String(n), season: s, title: `Nome ${id}`, container_extension: 'mp4' });
    const quer = { 1: ['11', '12'], 2: ['21'], 10: ['91'] };
    const t = [e(12, 2, 1), e(11, 1, 1)];
    for (const episodes of [{ 10: [e(91, 1, 10)], 1: t, 2: { 0: e(21, 1, 2) } }, [...t, e(21, 1, 2), e(91, 1, 10)], [t, [e(21, 1, 2)], [e(91, 1, 10)]]]) {
      const s = lerSerie('s', { info: [], episodes });
      assert.deepEqual(Object.fromEntries(Object.entries(s.seasons).map(([k, v]) => [k, v.map((x) => x.episode_id)])), quer);
    }
    assert.deepEqual(lerSerie('s', []).seasons, {});
    assert.equal(lerSerie('s', { episodes: { 1: [{ id: 1, title: 'SERIE S01E01' }] } }).seasons['1'][0].title, '');
  });
  it('filme sem ficha não quebra', () => {
    assert.equal(lerFilme([]).tmdb_id, null);
    assert.equal(lerFilme({ info: { tmdb_id: '603', backdrop_path: ['', 'http://x/b.jpg'], releasedate: '1999-03-31', duration_secs: 8160 } }).runtime, 136);
    assert.equal(lerFilme({ info: { backdrop_path: ['', 'http://x/b.jpg'] } }).backdrop, 'http://x/b.jpg');
  });
  it('guia em base64, com lixo no meio', () => {
    const b = (s: string) => Buffer.from(s).toString('base64');
    const g = lerGuia({ epg_listings: [{ title: b('Às 8h'), start_timestamp: '200', stop_timestamp: '300' }, { title: b('Antes'), start_timestamp: 100, stop_timestamp: 200 },
      { title: '', start_timestamp: 1, stop_timestamp: 2 }, { title: b('x'), start_timestamp: 5, stop_timestamp: 5 }] }, '7');
    assert.deepEqual(g.map((p) => p.title), ['Antes', 'Às 8h']);
    assert.deepEqual(lerGuia([], '7'), []);
  });
});

describe('títulos', () => {
  it('tira etiqueta e ano sem estragar o nome', () => {
    assert.deepEqual(limparTitulo('MATRIX 4K (1999) LEG'), { titulo: 'MATRIX', ano: '1999' });
    assert.deepEqual(limparTitulo('1917'), { titulo: '1917', ano: null });
    assert.deepEqual(limparTitulo('BLADE RUNNER 2049 2017'), { titulo: 'BLADE RUNNER 2049', ano: '2017' });
    assert.equal(rotuloDaVersao('X 4K LEG'), '4K · leg');
    assert.notEqual(chaveDaObra('DUNA 1984'), chaveDaObra('DUNA 2021'));
  });
});

const item = (id: number, name: string, mais: object = {}) => ({ stream_id: id, name, stream_icon: `http://i/${id}.jpg`, category_id: '1', container_extension: 'mp4', ...mais });
function catalogo(filmes: object[], cats = [{ category_id: '1', name: 'ACAO' }, { category_id: '2', name: 'XXX: ADULTOS' }]): Catalogo {
  return new Catalogo({ movie: { cats, itens: lerItens(filmes, 'movie') }, series: { cats: [], itens: [] } } satisfies Dados);
}
describe('o catálogo', () => {
  it('junta dublado e legendado num cartão, com as duas versões', () => {
    const [m, ...resto] = catalogo([item(1, '2067'), item(2, '2067 LEG')]).daCategoria('movie', '1');
    assert.equal(resto.length, 0);
    assert.deepEqual(m.versions?.map((v) => [v.play_id, v.label]), [['1', ''], ['2', 'leg']]);
  });
  it('não junta filmes diferentes de mesmo nome', () => {
    assert.equal(catalogo([item(1, 'A MUMIA'), item(2, 'A MUMIA')]).daCategoria('movie', '1').length, 2);
  });
  it('a busca ignora acento e põe o nome exato na frente', () => {
    const c = catalogo([item(1, 'O CORAÇÃO DE AÇO'), item(2, 'CORAÇÃO'), item(3, 'CORACAO VALENTE'), item(4, 'OUTRO')]);
    assert.deepEqual(c.buscar('movie', 'coracao').map((x) => x.id), ['2', '3', '1']);
    assert.deepEqual(c.buscar('movie', ' ! '), []);
  });
  it('adulto só aparece quando permitido', () => {
    const c = catalogo([item(1, 'X UM'), item(2, 'X DOIS', { category_id: '2' })]);
    assert.deepEqual(c.categorias('movie').map((x) => x.category_id), ['1']);
    assert.equal(c.buscar('movie', 'dois').length, 0);
    assert.equal(c.buscar('movie', 'dois', true).length, 1);
    assert.deepEqual(c.possuidos([{ titulos: ['X Dois'], ano: null, tipo: 'movie' }]), [null]);
  });
  it('acha o que o TMDB cita, e respeita o ano', () => {
    const c = catalogo([item(1, 'DUNA 2021'), item(2, 'O POÇO')]);
    const ache = (titulos: string[], ano: string) => c.possuidos([{ titulos, ano, tipo: 'movie' }])[0]?.id;
    assert.equal(ache(['Dune', 'Duna'], '2021'), '1');
    assert.equal(ache(['Duna'], '1984'), undefined);
    assert.equal(ache(['El hoyo', 'O Poço'], '2019'), '2');
  });
  it('lista vazia não quebra', () => {
    const c = catalogo([]);
    assert.deepEqual([c.fileiras(null), c.daCategoria('movie', null), c.contagem()], [[], [], { movie: 0, series: 0 }]);
  });
});

describe('TMDB', () => {
  it('na dúvida, nenhum', () => {
    assert.equal(escolher([{ id: 1, title: 'Matrix Revolutions' }], 'Matrix', null), null);
    assert.equal(escolher([{ id: 1, title: 'Duna', release_date: '1984-01-01' }, { id: 2, title: 'Duna', release_date: '2021-01-01' }], 'DUNA', '2021'), 2);
  });
  it('monta a ficha com campos faltando', () => {
    const f = montarFicha({ id: 5, name: 'S', recommendations: { results: [{ id: 9, name: 'T' }, { id: 9 }] } }, 'tv', 'BR', 'pt');
    assert.equal(f.e.title, 'S');
    assert.deepEqual(f.e.similar, [9]);
    assert.deepEqual(f.e.cast, []);
  });
  it('a classificação do país, com os descritores; sem ela, a dos EUA dizendo de onde veio', () => {
    const datas = (pais: string, ...r: Array<[string, string[]]>) => ({ iso_3166_1: pais, release_dates: r.map(([c, d]) => ({ certification: c, descriptors: d })) });
    const filme = (results: unknown[]) => montarFicha({ id: 1, title: 'F', release_dates: { results } }, 'movie', 'BR', 'pt').e;
    let e = filme([datas('US', ['R', []]), datas('BR', ['', []], ['16', []], ['16', ['Violence', 'Drugs']])]);
    assert.deepEqual([e.age_rating, e.age_rating_country, e.age_rating_descriptors], ['16', 'BR', ['Violence', 'Drugs']],
      'pula a data sem classificação e acha os descritores em outra data com a mesma');
    e = filme([datas('US', ['PG-13', []]), datas('BR', ['', []])]);
    assert.deepEqual([e.age_rating, e.age_rating_country], ['PG-13', 'US']);
    e = filme([datas('FR', ['12', []])]);
    assert.deepEqual([e.age_rating, e.age_rating_country], [null, null], 'outro país que não o do app nem os EUA não serve');
    const serie = montarFicha({ id: 2, name: 'S', created_by: [{ name: 'A' }, { name: 'B' }], production_countries: [{ iso_3166_1: 'TR', name: 'Turkey' }],
      content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-MA', descriptors: ['L', 'V'] }] } }, 'tv', 'ES', 'es').e;
    assert.deepEqual([serie.age_rating, serie.age_rating_country, serie.age_rating_descriptors], ['TV-MA', 'US', ['L', 'V']]);
    assert.deepEqual([serie.creators, serie.country_codes], [['A', 'B'], ['TR']]);
    const nr = montarFicha({ id: 3, name: 'N', content_ratings: { results: [{ iso_3166_1: 'ES', rating: 'NR' }, { iso_3166_1: 'US', rating: 'NR' }] } }, 'tv', 'ES', 'es').e;
    assert.equal(nr.age_rating, null, '"NR" é o TMDB dizendo que não há classificação');
  });
  it('reconhece os dois tipos de chave', () => {
    assert.ok(chaveValida('a'.repeat(32)) && chaveValida(['eyJh', 'eyJi', 'x-_1'].join('.')));
    assert.ok(!chaveValida('') && !chaveValida('a'.repeat(31)) && !chaveValida('a b'));
  });
});

it('o limite de pedidos é respeitado mesmo com falha', async () => {
  const l = comLimite(2); let agora = 0, pico = 0;
  const r = await Promise.allSettled([1, 2, 3, 4, 5].map((n) => l(async () => {
    pico = Math.max(pico, ++agora); await new Promise((ok) => setTimeout(ok, 2)); agora--;
    if (n === 2) throw new Error('x');
    return n;
  })));
  assert.equal(pico, 2);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 4);
});

it('os grupos da lista caem no gênero certo', () => {
  const quer: Record<string, string[]> = {
    sports: ['ESPORTES', 'COMBATE | +FIGHT', 'PREMIERE', 'ESPN', 'NBA LEAGUE PASS', 'NFL GAME PASS', 'MLS SEASON PASS', 'NHL CENTER ICE', 'MLB EXTRA INNINGS', 'PORTUGAL - ESPORTES'],
    adult: ['XXX: ADULTOS', 'XXX: ADULTOS 24H'], news: ['NOTICIAS'], kids: ['INFANTIS', 'DESENHOS 24H'],
  };
  for (const [g, nomes] of Object.entries(quer)) for (const n of nomes) assert.equal(genreFromGroup(n), g, n);
  for (const n of ['ESTADOS UNIDOS', 'CANADA', 'TELECINE']) assert.notEqual(genreFromGroup(n), 'adult', n);
});

describe('a lista em português com o app em outro idioma', () => {
  it('pergunta também no idioma da lista, sem repetir', () => {
    assert.deepEqual(idiomasDaBusca('es-ES'), ['pt-BR', 'es-ES', 'en-US']);
    assert.deepEqual(idiomasDaBusca('pt-BR'), ['pt-BR', 'en-US']);
  });
  it('entre dois filmes de mesmo nome, a capa decide', () => {
    const r = [{ id: 1, title: 'Fuga Mortal', poster_path: '/antigo.jpg' }, { id: 2, title: 'Fuga Mortal', poster_path: '/novo.jpg' }];
    assert.equal(escolher(r, 'Fuga Mortal', null, capaDoTmdb('https://image.tmdb.org/t/p/w600_and_h900_bestv2/novo.jpg')), 2);
    assert.equal(escolher(r, 'Fuga Mortal', null, capaDoTmdb('https://outro.site/x.jpg')), 1);
  });
  it('junta os nomes do mesmo título, sem misturar filme com série', () => {
    const c = (tmdb: number, tipo: 'movie' | 'series', ...titulos: string[]) => ({ tmdb, tipo, titulos, ano: '2025' });
    const r = juntarNomes([c(1, 'series', 'El dentista')], [c(1, 'movie', 'Outro'), c(1, 'series', 'Mistérios de um Dentista', 'El dentista')]);
    assert.deepEqual(r[0].titulos, ['El dentista', 'Mistérios de um Dentista']);
  });
});

describe('a chave colada pela pessoa', () => {
  const token = ['eyJhbGciOi', 'eyJzdWIi', 'a-b_c'].join('.'), curta = 'ab12'.repeat(8);
  it('aceita as duas, com o que vier em volta', () => {
    for (const x of [token, ` ${token}\n`, `Bearer ${token}`, `${token.slice(0, 9)}\n${token.slice(9)}`, `"${token}"`]) assert.equal(acharChave(x), token);
    for (const x of [curta, `API Key: ${curta} `, `TMDB_API_KEY=${curta}`]) assert.equal(acharChave(x), curta);
  });
  it('recusa o que não é chave', () => { for (const x of ['', 'olá', curta + 'a', curta.slice(1)]) assert.equal(acharChave(x), null); });
});
