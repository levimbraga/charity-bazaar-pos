import { useState } from 'react';
import { Button } from '../../components/Button';
import { PinPad } from '../../components/PinPad';
import { useToast } from '../../components/toastContext';
import { changePin } from '../../db/repo/settingsRepo';
import { DEFAULT_PIN, PIN_LENGTH } from '../../lib/pin';

export const PIN_DISCLAIMER =
  'O PIN só evita mudanças sem querer. Não é uma senha de segurança: quem usa este computador consegue ver e alterar os dados.';

export function PinSection({ onChanged }: { onChanged: () => void }) {
  const toast = useToast();
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [error, setError] = useState<string | null>(null);
  const step = first.length < PIN_LENGTH ? 'first' : 'second';

  async function finish(repeat: string) {
    if (repeat !== first) {
      setError('Os dois PINs não são iguais. Comece de novo.');
      setFirst('');
      setSecond('');
      return;
    }
    if (repeat === DEFAULT_PIN) {
      setError(`Escolha um PIN diferente de ${DEFAULT_PIN}.`);
      setFirst('');
      setSecond('');
      return;
    }
    await changePin(repeat);
    setFirst('');
    setSecond('');
    setError(null);
    toast.show({ kind: 'success', message: 'PIN alterado. Anote num lugar seguro.' });
    onChanged();
  }

  return (
    <section aria-labelledby="config-pin" className="max-w-xl">
      <h2 id="config-pin" className="mb-2 text-xl font-bold">
        Trocar o PIN
      </h2>
      <p className="mb-3 text-muted">{PIN_DISCLAIMER}</p>
      <div className="flex flex-col items-start gap-2">
        {step === 'first' ? (
          <PinPad
            key="first"
            label="Novo PIN (4 números)"
            value={first}
            onChange={(pin) => {
              setFirst(pin);
              setError(null);
            }}
            error={error}
            autoFocus
          />
        ) : (
          <PinPad
            key="second"
            label="Repita o novo PIN"
            value={second}
            onChange={setSecond}
            onComplete={(pin) => void finish(pin)}
            autoFocus
          />
        )}
        {step === 'second' && (
          <Button
            onClick={() => {
              setFirst('');
              setSecond('');
            }}
          >
            Começar de novo
          </Button>
        )}
      </div>
    </section>
  );
}
