/**
 * A cifra entre o celular e a TV. Os dois lados usam este arquivo.
 *
 * É JS puro porque `crypto.subtle` não existe numa página aberta por http na
 * rede de casa. `getRandomValues` existe, e é dele que vêm chave e nonce.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { bytesToUtf8, managedNonce, randomBytes, utf8ToBytes } from '@noble/ciphers/utils.js';

export const paraTexto = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export function deTexto(t: string): Uint8Array {
  const s = atob(t.replace(/-/g, '+').replace(/_/g, '/'));
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}
export const chaveNova = (): string => paraTexto(randomBytes(32));
export const idNovo = (): string => paraTexto(randomBytes(16));

export const cifrar = (chave: string, o: unknown): string =>
  paraTexto(managedNonce(xchacha20poly1305)(deTexto(chave)).encrypt(utf8ToBytes(JSON.stringify(o))));
/** Lança se a chave não é a certa ou se um único bit mudou. */
export const decifrar = (chave: string, t: string): unknown =>
  JSON.parse(bytesToUtf8(managedNonce(xchacha20poly1305)(deTexto(chave)).decrypt(deTexto(t))));
