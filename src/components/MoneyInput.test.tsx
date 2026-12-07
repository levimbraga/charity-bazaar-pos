// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { applyKeypadKey } from './keypad';
import { MoneyInput } from './MoneyInput';
import { NumericKeypad } from './NumericKeypad';

function Field({ error }: { error?: string }) {
  const [text, setText] = useState('');
  return (
    <>
      <MoneyInput label="Valor recebido" value={text} onChange={setText} error={error} />
      <NumericKeypad onKey={(key) => setText((current) => applyKeypadKey(current, key))} />
    </>
  );
}

describe('MoneyInput', () => {
  it('has a visible label tied to the field', () => {
    render(<Field />);
    expect(screen.getByLabelText('Valor recebido')).toBeInstanceOf(HTMLInputElement);
  });

  it('accepts digits and a comma, and drops everything else', async () => {
    const user = userEvent.setup();
    render(<Field />);
    const input = screen.getByLabelText<HTMLInputElement>('Valor recebido');
    await user.type(input, 'a1b2,x5-0');
    expect(input.value).toBe('12,50');
  });

  it('accepts a dot as the decimal separator', async () => {
    const user = userEvent.setup();
    render(<Field />);
    const input = screen.getByLabelText<HTMLInputElement>('Valor recebido');
    await user.type(input, '7.5');
    expect(input.value).toBe('7.5');
    await user.tab(); // leaving the field shows it the Brazilian way
    expect(input.value).toBe('7,5');
  });

  it('typing "1.234,56" gives R$ 1.234,56, not R$ 1,23', async () => {
    const user = userEvent.setup();
    render(<Field />);
    const input = screen.getByLabelText<HTMLInputElement>('Valor recebido');
    await user.type(input, '1.234,56');
    expect(input.value).toBe('1234,56');
  });

  it('shows the error next to the field and marks it invalid', () => {
    render(<Field error="Digite um valor maior que zero." />);
    expect(screen.getByRole('alert').textContent).toBe('Digite um valor maior que zero.');
    expect(screen.getByLabelText('Valor recebido').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('NumericKeypad', () => {
  it('types into the field', async () => {
    const user = userEvent.setup();
    render(<Field />);
    for (const name of ['1', '5', 'Vírgula', '5', '0', 'Apagar']) {
      await user.click(screen.getByRole('button', { name }));
    }
    expect(screen.getByLabelText<HTMLInputElement>('Valor recebido').value).toBe('15,5');
  });

  it('never takes the focus away from the field', () => {
    render(<Field />);
    const input = screen.getByLabelText('Valor recebido');
    input.focus();
    const key = screen.getByRole('button', { name: '7' });
    // The browser only moves focus if mousedown is not prevented.
    expect(fireEvent.mouseDown(key)).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(key.tabIndex).toBe(-1);
  });

  it('does nothing when disabled', async () => {
    const user = userEvent.setup();
    const onKey = vi.fn();
    render(<NumericKeypad onKey={onKey} disabled />);
    await user.click(screen.getByRole('button', { name: '7' }));
    expect(onKey).not.toHaveBeenCalled();
  });
});
