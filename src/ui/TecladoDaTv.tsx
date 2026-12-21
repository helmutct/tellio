/** Teclado de tela para escrever endereço, usuário e senha com o controle remoto. */
import { useState } from 'react';
import { FocusButton } from './FocusButton';
import { Icon } from './Icon';
import { color, radius } from './tokens';

const LETRAS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const SINAIS = ['1234567890', '.:/-_@?&=#', '!$%*+,;~', '()[]{}\'"'];
const lado = 62, vao = 8;

export function TecladoDaTv({ onTecla, onApagar }: { onTecla: (c: string) => void; onApagar: () => void }) {
  const [maiuscula, setMaiuscula] = useState(false);
  const [sinais, setSinais] = useState(false);
  const linhas = sinais ? SINAIS : LETRAS;
  const tecla = (k: string, conteudo: React.ReactNode, aoApertar: () => void, largura = lado, ligada = false) => (
    <div key={k} style={{ marginRight: vao }}>
      <FocusButton focusKey={`tec-${k}`} variant="chip" radiusPx={radius.md} onEnter={aoApertar}>
        <span style={{
          width: largura, height: lado, display: 'grid', placeItems: 'center', borderRadius: radius.md, fontSize: 26, fontWeight: 600,
          background: ligada ? color.surfaceActive : color.surfaceHi, color: color.text,
        }}>{conteudo}</span>
      </FocusButton>
    </div>
  );
  return (
    <div>
      {linhas.map((l, i) => (
        <div key={i} style={{ display: 'flex', marginBottom: vao }}>
          {l.split('').map((c, j) => {
            const v = maiuscula && !sinais ? c.toUpperCase() : c;
            return tecla(`${i}-${j}`, v, () => onTecla(v));
          })}
        </div>
      ))}
      <div style={{ display: 'flex' }}>
        {tecla('maiuscula', 'Aa', () => { setSinais(false); setMaiuscula((x) => !x); }, 110, maiuscula)}
        {tecla('sinais', '.:/', () => setSinais((x) => !x), 110, sinais)}
        {tecla('com', '.com', () => onTecla('.com'), 110)}
        {tecla('http', 'http://', () => onTecla('http://'), 150)}
        {tecla('apagar', <Icon name="chevronLeft" size={26} />, onApagar, 110)}
      </div>
    </div>
  );
}
