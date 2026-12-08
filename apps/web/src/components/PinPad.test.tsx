// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PinPad } from './PinPad';

function Harness({ onComplete }: { onComplete: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  return (
    <>
      <PinPad
        label="Digite o PIN"
        value={pin}
        onChange={setPin}
        onComplete={onComplete}
        autoFocus
      />
      <output data-testid="length">{pin.length}</output>
    </>
  );
}

describe('PinPad', () => {
  it('completes on the fourth digit using the on-screen buttons', async () => {
    const onComplete = vi.fn();
    render(<Harness onComplete={onComplete} />);
    for (const digit of ['4', '7', '1']) {
      await userEvent.click(screen.getByRole('button', { name: digit }));
    }
    expect(onComplete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '9' }));
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('4719');
    // a fifth digit is ignored
    await userEvent.click(screen.getByRole('button', { name: '5' }));
    expect(screen.getByTestId('length').textContent).toBe('4');
  });

  it('accepts the keyboard, including Backspace, and never shows the digits', async () => {
    const onComplete = vi.fn();
    render(<Harness onComplete={onComplete} />);
    await userEvent.keyboard('12{Backspace}345');
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('1345');
    expect(screen.getByRole('group', { name: /Digite o PIN/ }).textContent).not.toContain('1345');
  });

  it('"Apagar" removes the last digit', async () => {
    render(<Harness onComplete={() => undefined} />);
    await userEvent.keyboard('12');
    await userEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    expect(screen.getByTestId('length').textContent).toBe('1');
  });
});
