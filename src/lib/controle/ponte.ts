/** A parte nativa: o servidor na rede de casa, as teclas e o volume. Só Android. */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface ControleLocalPlugin {
  iniciar(): Promise<{ ip: string | null; porta: number }>;
  responder(o: { id: string; status: number; corpo: string }): Promise<void>;
  tecla(o: { codigo: number }): Promise<void>;
  volume(o: { sentido: 1 | -1 | 0 }): Promise<void>;
  /** A lista deixada na pasta do app, lida e apagada. Vazio quando não há. */
  /** Lê e apaga um arquivo que foi copiado pelo cabo para a pasta do app. */
  arquivoCopiado(o: { qual: 'lista' | 'tmdb' }): Promise<{ texto: string }>;
  addListener(e: 'pedido', f: (p: { id: string; corpo: string }) => void): Promise<PluginListenerHandle>;
}
export const ControleLocal = registerPlugin<ControleLocalPlugin>('ControleLocal');

/** Códigos de tecla do Android (KeyEvent). */
export const CODIGO = { cima: 19, baixo: 20, esquerda: 21, direita: 22, ok: 23, voltar: 4 } as const;
