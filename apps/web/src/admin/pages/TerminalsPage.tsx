import { TERMINAL_NAME_MAX, TERMINAL_NAME_MIN } from '@charity-bazaar-pos/domain/cashDay';
import type { ISODateTime } from '@charity-bazaar-pos/domain/types';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toastContext';
import { describeTerminal } from '../../features/sessao/closingText';
import { formatDate, formatTime } from '../../lib/format';
import { adminApi, type AdminTerminal } from '../adminApi';
import { adminErrorMessage } from '../adminText';
import { Card, PageTitle, QueryView } from '../ui';
import { useAdminData } from '../useAdminData';

function RenameModal({
  terminal,
  onClose,
  onSaved,
}: {
  terminal: AdminTerminal;
  onClose: () => void;
  onSaved: () => void;
}) {
  const nameId = useId();
  const [name, setName] = useState(terminal.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    if (name.trim().length < TERMINAL_NAME_MIN) {
      setError('Dê um nome ao computador, por exemplo “Caixa 1”.');
      return;
    }
    setBusy(true);
    try {
      await adminApi.updateTerminal(terminal.id, { name: name.trim() });
      onSaved();
    } catch (failure) {
      setError(adminErrorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Mudar o nome do ${terminal.name}`}
      onClose={onClose}
      size="sm"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          if (!event.repeat) void save();
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Voltar</Button>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>
            Salvar
          </Button>
        </>
      }
    >
      <label htmlFor={nameId} className="mb-1 block font-semibold">
        Nome do computador
      </label>
      <input
        id={nameId}
        type="text"
        autoComplete="off"
        data-autofocus
        maxLength={TERMINAL_NAME_MAX}
        value={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${nameId}-error` : undefined}
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
        className={`min-h-12 w-full rounded-lg border-2 px-3 text-xl ${error ? 'border-danger' : 'border-slate-400'}`}
      />
      {error && (
        <p id={`${nameId}-error`} role="alert" className="mt-1 font-semibold text-danger">
          {error}
        </p>
      )}
      <p className="mt-2 text-muted">
        A letra das vendas ({terminal.shortCode}) não muda. O nome novo aparece no computador em
        alguns segundos.
      </p>
    </Modal>
  );
}

/** The computers of the cash register: link a new one, rename, remove a lost one. */
export default function TerminalsPage() {
  const toast = useToast();
  const query = useAdminData('terminals', adminApi.terminals, 30_000);
  const [code, setCode] = useState<{ code: string; expiresAt: ISODateTime } | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<AdminTerminal | null>(null);
  const [removing, setRemoving] = useState<AdminTerminal | null>(null);
  const [busy, setBusy] = useState(false);

  async function createCode() {
    setCreating(true);
    try {
      setCode(await adminApi.createPairingCode());
    } catch (error) {
      toast.show({ kind: 'error', message: adminErrorMessage(error) });
    } finally {
      setCreating(false);
    }
  }

  async function remove(terminal: AdminTerminal) {
    setBusy(true);
    try {
      await adminApi.updateTerminal(terminal.id, { active: false });
      toast.show({
        kind: 'success',
        message: `${terminal.name} retirado do bazar. Ele não envia nem recebe mais nada.`,
      });
      setRemoving(null);
      await query.reload();
    } catch (error) {
      toast.show({ kind: 'error', message: adminErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle title="Computadores do caixa">
        <p>Cada computador que vende é ligado ao bazar uma vez, com um código.</p>
        <p data-testid="support-hint">
          O contato do suporte técnico, que aparece na tela “?” de cada caixa, fica em{' '}
          <Link to="/config" className="text-link">
            Configurações → Suporte técnico
          </Link>
          .
        </p>
      </PageTitle>

      <Card className="mb-3">
        {code ? (
          <div data-testid="pairing-code">
            <p className="font-semibold">Código para ligar o computador novo:</p>
            <p className="money my-1 text-center text-5xl font-bold tracking-[0.2em]">
              {code.code}
            </p>
            <p className="text-slate-700">
              Vale por 10 minutos (até as {formatTime(code.expiresAt)}) e serve para um computador
              só. No computador novo, abra o caixa e digite o código na tela “Ligar este computador
              ao bazar”.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button disabled={creating} onClick={() => void createCode()}>
                Gerar outro código
              </Button>
              <Button onClick={() => setCode(null)}>Esconder</Button>
            </div>
          </div>
        ) : (
          <>
            <Button
              variant="primary"
              size="lg"
              disabled={creating}
              onClick={() => void createCode()}
            >
              Adicionar computador do caixa
            </Button>
            <p className="mt-2 text-slate-700">
              Aparece um código de 6 números para digitar no computador novo.
            </p>
          </>
        )}
      </Card>

      <QueryView query={query}>
        {({ terminals, serverTime }) =>
          terminals.length === 0 ? (
            <p className="rounded-lg border border-line bg-white px-4 py-6 text-center text-lg text-slate-700">
              Nenhum computador ligado ao bazar ainda.
            </p>
          ) : (
            <ul className="space-y-2" data-testid="terminals-list">
              {terminals.map((terminal) => {
                const line = describeTerminal(terminal, serverTime);
                return (
                  <li
                    key={terminal.id}
                    className={`rounded-lg border border-line px-3 py-2 ${terminal.active ? 'bg-white' : 'bg-slate-100'}`}
                  >
                    <p className="text-xl font-bold">
                      {terminal.name}{' '}
                      <span className="font-semibold text-slate-700">
                        (letra {terminal.shortCode})
                      </span>
                    </p>
                    <p className="text-slate-700">
                      {terminal.active ? (
                        <>
                          <span
                            aria-hidden="true"
                            className={line.ok ? 'text-success-strong' : 'text-amber-700'}
                          >
                            {line.ok ? '✓ ' : '⚠ '}
                          </span>
                          {line.text}
                        </>
                      ) : (
                        <strong>Retirado do bazar: não envia nem recebe vendas.</strong>
                      )}{' '}
                      · ligado ao bazar em {formatDate(terminal.pairedAt)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        aria-label={`Mudar o nome do ${terminal.name}`}
                        onClick={() => setRenaming(terminal)}
                      >
                        Mudar o nome
                      </Button>
                      {terminal.active && (
                        <Button
                          aria-label={`Retirar o ${terminal.name} do bazar`}
                          onClick={() => setRemoving(terminal)}
                        >
                          Retirar do bazar
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </QueryView>

      {renaming && (
        <RenameModal
          terminal={renaming}
          onClose={() => setRenaming(null)}
          onSaved={() => {
            setRenaming(null);
            toast.show({ kind: 'success', message: 'Nome alterado.' });
            void query.reload();
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={`Retirar o ${removing.name} do bazar?`}
          confirmLabel="Retirar do bazar"
          danger
          busy={busy}
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
        >
          <p>
            Use quando um computador foi perdido, roubado ou não vai mais ser usado. Ele para de
            enviar e receber vendas na hora. Para desligar o computador no fim do dia, não precisa
            disto.
          </p>
          <p className="mt-2">
            As vendas que ele já enviou continuam guardadas. Para ele voltar, e para enviar o que
            ficou só nele, é preciso ligar de novo com um código novo.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
