import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'node:test';

// `PluginCall.getLong` devolve nulo quando o JSON traz um Integer: retomar e
// avançar voltavam ao zero, sem erro nenhum.
it('nenhum plugin lê número com getLong', () => {
  const raiz = join(import.meta.dirname, '../../android/app/src/main/java');
  const ks = readdirSync(raiz, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.kt'));
  assert.ok(ks.length >= 2);
  for (const k of ks) assert.ok(!/call\.getLong\(/.test(readFileSync(join(raiz, k), 'utf8')), k);
});
