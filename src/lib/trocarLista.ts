/** Trocar ou tirar a lista deste aparelho, junto com tudo o que veio dela. */
import { clearAllCaches } from './cacheRegistry';
import { esquecerCatalogo } from './provedor/catalogoCliente';
import { esquecerLista, gravarLista, lerLista, type Lista } from './provedor/fonte';
import { esquecerGuia } from './provedor/guia';
import { kvLimpar } from './provedor/kv';

export function trocarLista(l: Lista): void {
  const antes = lerLista();
  // A mesma conta (senha nova, endereço https): o que está guardado continua valendo.
  const mesma = antes?.id === l.id;
  if (antes && !mesma) { clearAllCaches(); void kvLimpar(l.id); }
  gravarLista(mesma ? { ...l, carimbo: antes.carimbo, atualizadaEm: antes.atualizadaEm } : l);
  esquecerCatalogo(); esquecerGuia();
}

/** Favoritos e "continuar assistindo" ficam: valem se a mesma lista voltar. */
export function esquecerTudo(): void {
  esquecerLista(); esquecerCatalogo(); esquecerGuia();
  clearAllCaches(); void kvLimpar();
}
