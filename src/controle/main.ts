/** A página que a TV entrega ao celular: põe a lista e vira controle remoto. */
import { urlParaOApp } from '../lib/controle/conviteDoApp';
import type { Acao, Comando, EstadoDaTv, Resposta, Tecla } from '../lib/controle/protocolo';
import { acharChave, PAGINA_DA_CHAVE } from '../lib/provedor/chaveTmdb';
import { Cliente, Falha, type Guardado } from './cliente';
import { tradutor, type Chave } from './textos';

const GUARDA = 'tellio-controle';
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const { idioma, t } = tradutor(navigator.languages ?? [navigator.language]);
document.documentElement.lang = idioma;
for (const e of document.querySelectorAll<HTMLElement>('[data-t]')) e.textContent = t(e.dataset.t as Chave);
for (const e of document.querySelectorAll<HTMLElement>('[data-al]')) e.setAttribute('aria-label', t(e.dataset.al as Chave));
$<HTMLInputElement>('#busca').placeholder = t('busca');
$('#busca').setAttribute('aria-label', t('busca'));

const ler = (): Guardado | null => { try { return JSON.parse(localStorage.getItem(GUARDA) || 'null') as Guardado | null; } catch { return null; } };
const guardar = (g: Guardado | null) => { try { if (g) localStorage.setItem(GUARDA, JSON.stringify(g)); else localStorage.removeItem(GUARDA); } catch { /* aba anônima */ } };

const cliente = new Cliente(async (corpo) => {
  const r = await fetch('/m', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corpo, cache: 'no-store' });
  return { status: r.status, corpo: await r.text() };
}, ler());

const aviso = $('#aviso');
let avisoAte = 0;
function avisar(s: string, tipo: '' | 'bom' | 'mau' = '', ms = 5000): void { aviso.textContent = s; aviso.className = tipo; avisoAte = Date.now() + ms; }

function mostrar(q: 'parado' | 'lista' | 'controle'): void {
  for (const s of ['parado', 'lista', 'controle']) $(`#${s}`).hidden = s !== q;
  $('#mais').hidden = $('#tmdbBloco').hidden = q !== 'controle';
}
let trocando = false, perdido = false;

function falhou(e: unknown): void {
  if (e instanceof Falha && e.motivo === 'codigo') { guardar(null); cliente.eu = null; perdido = true; mostrar('parado'); avisar(''); return; }
  avisar(t('semTv'), 'mau', 2500);
}
async function pedir(c: Comando): Promise<Resposta | null> {
  try {
    const r = await cliente.pedir(c);
    if (!r.ok && r.erro === 'confirme') avisar(t('confirme'), 'mau');
    return r;
  } catch (e) { falhou(e); return null; }
}

const relogio = (ms: number) => {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};
function pintar(e: EstadoDaTv & { temLista: boolean; temTmdb: boolean }): void {
  if (!trocando) mostrar(e.temLista ? 'controle' : 'lista');
  const toca = e.tela === 'player';
  $('#agora b').textContent = toca ? e.titulo : t('nada');
  $('#agora span').textContent = toca && !e.aoVivo && e.dur > 0 ? `${relogio(e.pos)} / ${relogio(e.dur)}` : '';
  $('#tocando').hidden = !toca;
  $('#tocar').textContent = t(e.tocando ? 'pausar' : 'tocar');
  for (const b of document.querySelectorAll<HTMLElement>('.vod')) b.hidden = e.aoVivo;
  for (const b of document.querySelectorAll<HTMLElement>('.vivo')) b.hidden = !e.aoVivo;
  $('#tmdbTem').hidden = !e.temTmdb;
  $('#tmdbPassos').hidden = e.temTmdb;
  if (Date.now() > avisoAte) avisar('', '', 0);
}

let perguntando = false;
async function atualizar(primeira = false): Promise<void> {
  if (perguntando || perdido || !cliente.eu || (document.hidden && !primeira)) return;
  perguntando = true;
  const r = await pedir({ op: 'estado' });
  perguntando = false;
  if (r?.ok && r.estado) pintar(r.estado);
}

for (const b of document.querySelectorAll<HTMLElement>('[data-k],[data-a]')) {
  const c: Comando = b.dataset.k ? { op: 'tecla', tecla: b.dataset.k as Tecla } : { op: 'acao', acao: b.dataset.a as Acao };
  const repete = /^(cima|baixo|esquerda|direita|volume)/.test(b.dataset.k ?? b.dataset.a ?? '');
  let r: ReturnType<typeof setTimeout> | undefined, voando = false;
  const vai = async () => { if (voando) return; voando = true; await pedir(c); voando = false; };
  const solta = () => { clearInterval(r); r = undefined; };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    solta();
    void vai();
    navigator.vibrate?.(8);
    if (repete) r = setTimeout(() => { r = setInterval(() => void vai(), 130); }, 420);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, solta);
  b.addEventListener('click', (e) => { if (e.detail === 0) void vai(); }); // teclado e leitor de tela
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}

let escrevendo: ReturnType<typeof setTimeout> | undefined;
$<HTMLInputElement>('#busca').addEventListener('input', (e) => {
  const texto = (e.target as HTMLInputElement).value;
  clearTimeout(escrevendo);
  escrevendo = setTimeout(() => void pedir({ op: 'texto', texto }), 250);
});

$<HTMLFormElement>('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement, d = new FormData(f), v = (k: string) => String(d.get(k) ?? '').trim();
  const b = f.querySelector('button')!;
  b.disabled = true;
  avisar(t('conferindo'), '', 120_000);
  const r = await pedir({ op: 'lista', link: v('link'), servidor: v('servidor'), usuario: v('usuario'), senha: v('senha') });
  b.disabled = false;
  if (!r) return;
  if (r.ok) { f.reset(); trocando = false; avisar(t('pronto'), 'bom'); void atualizar(); }
  else if (r.erro !== 'confirme') avisar(t((['link', 'recusada', 'inativa', 'nao-e-painel', 'sem-rede', 'negado'].includes(r.erro) ? `${r.erro}!` : 'semTv') as Chave), 'mau', 20_000);
});
$<HTMLFormElement>('#tmdb').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement, colado = String(new FormData(f).get('chave') ?? '');
  if (!colado.trim()) return;
  // O aviso fica junto do campo: o do topo está fora da tela quando se cola a chave.
  const dizer = (s: string, tipo: string) => { $('#tmdbAviso').textContent = s; $('#tmdbAviso').className = tipo; };
  const chave = acharChave(colado);
  if (!chave) { dizer(t('tmdbForma!'), 'mau'); return; }
  const b = f.querySelector('button')!;
  b.disabled = true; dizer('…', '');
  const r = await pedir({ op: 'tmdb', chave });
  b.disabled = false;
  if (!r) { dizer(t('semTv'), 'mau'); return; }
  if (r.ok) f.reset();
  dizer(r.ok ? t('pronto') : r.erro === 'recusada' ? t('tmdb!') : t('sem-rede!'), r.ok ? 'bom' : 'mau');
  void atualizar();
});
$<HTMLAnchorElement>('#tmdbLink').href = PAGINA_DA_CHAVE;
$('#trocar').addEventListener('click', () => { trocando = true; mostrar('lista'); scrollTo(0, 0); });

const levar = $('#levar');
levar.hidden = !/Android/i.test(navigator.userAgent);
levar.addEventListener('click', async () => {
  avisar(t('confirme'), '', 70_000);
  const r = await pedir({ op: 'levar' });
  if (!r) return;
  if (!r.ok || !r.lista) { avisar(t('negado!'), 'mau'); return; }
  avisar(t('pronto'), 'bom');
  const [esquema, resto] = urlParaOApp(r.lista.link).split('://');
  location.href = `intent://${resto}#Intent;scheme=${esquema};package=io.github.helmutct.tellio;end`;
});

function nomeDoAparelho(): string {
  const ua = navigator.userAgent;
  return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? (/Android [\d.]+; ([^;)]+)/.exec(ua)?.[1].replace(/ Build.*/, '').replace(/^K$/, 'Android') ?? 'Android') : 'PC';
}

async function comecar(): Promise<void> {
  const [doQr, para] = location.hash.slice(1).split('.');
  // Tira a chave do endereço: ela já vai ser gasta e não deve ficar no histórico.
  if (doQr) history.replaceState(null, '', location.pathname);
  if (/^[\w-]{43}$/.test(doQr)) {
    try { guardar(await cliente.parear(doQr, nomeDoAparelho())); } catch (e) { if (!cliente.eu) { falhou(e); if (!(e instanceof Falha && e.motivo === 'codigo')) mostrar('parado'); return; } }
  }
  if (!cliente.eu) { mostrar('parado'); return; }
  mostrar('controle'); // já dá para usar enquanto a TV não responde
  if (para === 'tmdb') { $<HTMLDetailsElement>('#tmdbBloco').open = true; $('#tmdbBloco').scrollIntoView(); }
  await atualizar(true);
  setInterval(() => void atualizar(), 1000);
  document.addEventListener('visibilitychange', () => void atualizar());
}
// Ler um QR com a página já aberta só muda o `#`.
addEventListener('hashchange', () => { if (location.hash.length > 1) location.reload(); });
void comecar();
