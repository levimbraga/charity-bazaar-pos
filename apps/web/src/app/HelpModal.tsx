import { Link } from 'react-router';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { TroubleBlock } from '../features/guia/TroubleBlock';
import { useRegister } from '../hooks/useRegister';
import { useSupport } from '../hooks/useTagSettings';

const SHORTCUTS: [keys: string, action: string][] = [
  ['F2', 'Valor avulso (peça sem etiqueta)'],
  ['F4', 'Pagar'],
  ['F8', 'Limpar a venda'],
  ['F9', 'Movimentar gaveta (sangria ou reforço de troco)'],
  ['F1 ou ?', 'Abrir esta ajuda'],
  ['Esc', 'Fechar a janela aberta'],
  ['1 · 2 · 3 · 4', 'No pagamento: Dinheiro · Débito · Crédito · Pix'],
  ['Enter', 'No pagamento: finalizar a venda'],
];

export function HelpModal({ onClose }: { onClose: () => void }) {
  const support = useSupport();
  const terminalName = useRegister()?.identity?.terminal.name ?? 'caixa';
  return (
    <Modal
      title="Ajuda e atalhos"
      onClose={onClose}
      size="lg"
      footer={
        <>
          <div className="flex gap-4">
            <Link to="/guia" onClick={onClose} className="text-link">
              Guia do operador
            </Link>
            <Link to="/sobre" onClick={onClose} className="text-link">
              Sobre o sistema
            </Link>
          </div>
          <Button variant="primary" onClick={onClose} data-autofocus>
            Entendi
          </Button>
        </>
      }
    >
      <div className="grid gap-6 sm:grid-cols-2">
        <section>
          <h3 className="mb-2 text-lg font-bold">Como vender</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Leia a etiqueta de cada peça com o leitor.</li>
            <li>Sem etiqueta? Toque no botão do valor ou em “Valor avulso”.</li>
            <li>Confira o total e toque em PAGAR.</li>
            <li>Escolha a forma de pagamento e finalize.</li>
            <li>Errou? Toque em “Desfazer” logo depois da venda, ou cancele em Vendas.</li>
          </ol>
        </section>
        <section>
          <h3 className="mb-2 text-lg font-bold">Atalhos do teclado</h3>
          <table className="w-full">
            <tbody>
              {SHORTCUTS.map(([keys, action]) => (
                <tr key={keys} className="border-b border-line last:border-0">
                  <th scope="row" className="py-1.5 pr-3 text-left whitespace-nowrap">
                    <kbd className="rounded border border-slate-400 bg-slate-100 px-1.5 py-0.5 font-sans text-sm">
                      {keys}
                    </kbd>
                  </th>
                  <td className="py-1.5">{action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <div className="mt-6 rounded-lg border-2 border-amber-600 bg-amber-50 p-4">
        <TroubleBlock contact={support} terminalName={terminalName} />
      </div>
    </Modal>
  );
}
