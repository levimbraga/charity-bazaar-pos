import { useId, useState } from 'react';
import { Button } from '../../components/Button';
import { applyKeypadKey } from '../../components/keypad';
import { Modal } from '../../components/Modal';
import { MoneyInput } from '../../components/MoneyInput';
import { NumericKeypad } from '../../components/NumericKeypad';
import { MAX_CUSTOM_LABEL_LENGTH } from '@charity-bazaar-pos/domain/cart';
import { parseBRLDetailed } from '@charity-bazaar-pos/domain/money';
import type { Cents } from '@charity-bazaar-pos/domain/types';

export function CustomAmountModal({
  onAdd,
  onClose,
}: {
  onAdd: (priceCents: Cents, label: string) => void;
  onClose: () => void;
}) {
  const descriptionId = useId();
  const [text, setText] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const parsed = parseBRLDetailed(text);
    if (!parsed.ok) {
      setError(
        parsed.reason === 'too_large'
          ? 'O valor máximo é R$ 9.999,99.'
          : 'Digite o valor da peça, por exemplo 12,00.',
      );
      return;
    }
    if (parsed.cents <= 0) {
      setError('Digite um valor maior que zero.');
      return;
    }
    onAdd(parsed.cents, description);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <Modal
      title="Valor avulso"
      onClose={onClose}
      onKeyDown={onKeyDown}
      footer={
        <>
          <Button onClick={onClose} hotkey="Esc">
            Voltar
          </Button>
          <Button variant="primary" size="lg" onClick={submit} hotkey="Enter">
            Adicionar
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-5">
        <div className="min-w-56 flex-1 space-y-4">
          <MoneyInput
            label="Valor da peça"
            value={text}
            onChange={(next) => {
              setText(next);
              setError(null);
            }}
            error={error}
            size="lg"
            autoFocus
          />
          <div>
            <label htmlFor={descriptionId} className="mb-1 block font-semibold">
              Descrição (opcional)
            </label>
            <input
              id={descriptionId}
              type="text"
              value={description}
              maxLength={MAX_CUSTOM_LABEL_LENGTH}
              autoComplete="off"
              placeholder="Ex.: casaco, sapato"
              onChange={(event) => setDescription(event.target.value)}
              className="min-h-12 w-full rounded-lg border-2 border-slate-400 px-3 text-lg"
            />
          </div>
        </div>
        <NumericKeypad
          onKey={(key) => {
            setText((current) => applyKeypadKey(current, key));
            setError(null);
          }}
        />
      </div>
    </Modal>
  );
}
