import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'node:test';

const RAIZ = join(import.meta.dirname, '../..');
const arquivos = (d: string): string[] => readdirSync(join(RAIZ, d), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.(tsx?|html|json|js|java|kt|xml)$/.test(f.name) && !/\.test\.ts$/.test(f.name) && !/[/\\](build|assets)([/\\]|$)/.test(f.parentPath))
  .map((f) => join(f.parentPath, f.name));

// O app não tem servidor. Um endereço nosso aqui é um pedido que nunca responde.
it('nenhum endereço nosso no app', () => {
  const todos = [...arquivos('src'), ...arquivos('web'), ...arquivos('public-web'), ...arquivos('android/app/src'), join(RAIZ, 'config.xml'), join(RAIZ, 'capacitor.config.ts'), join(RAIZ, 'index.html')];
  assert.ok(todos.length > 100);
  assert.deepEqual(todos.filter((f) => /cognito|cloudfront|amazonaws|execute-api/i.test(readFileSync(f, 'utf8'))), []);
});
