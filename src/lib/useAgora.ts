import { useEffect, useState } from 'react';

const agora = () => Math.floor(Date.now() / 1000);
/** A hora em segundos, andando de minuto em minuto. A TV passa dias na mesma
 *  tela: uma hora lida só ao montar congela o "no ar agora". */
export function useAgora(): number {
  const [s, setS] = useState(agora);
  useEffect(() => {
    const anda = () => setS(agora());
    const id = setInterval(anda, 60_000);
    document.addEventListener('visibilitychange', anda);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', anda); };
  }, []);
  return s;
}
