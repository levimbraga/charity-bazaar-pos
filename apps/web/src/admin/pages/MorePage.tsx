import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { useAdminSession } from '../sessionContext';
import { PageTitle } from '../ui';

const LINKS = [
  {
    to: '/tags',
    label: 'Tags da gráfica',
    detail: 'Baixar a arte das tags, mudar os contatos impressos.',
  },
  {
    to: '/computadores',
    label: 'Computadores do caixa',
    detail: 'Ligar um computador novo, mudar o nome, retirar do bazar.',
  },
  {
    to: '/config',
    label: 'Configurações',
    detail: 'Nome do bazar, contato do suporte técnico, PIN dos computadores e senha do painel.',
  },
  { to: '/copia', label: 'Cópia de segurança', detail: 'Baixar uma cópia de tudo.' },
] as const;

/** On a phone, what does not fit in the bar at the bottom. */
export default function MorePage() {
  const { signOut } = useAdminSession();
  return (
    <>
      <PageTitle title="Mais" />
      <ul className="space-y-2">
        {LINKS.map((link) => (
          <li key={link.to}>
            <Link
              to={link.to}
              className="block rounded-lg border border-line bg-white px-4 py-3 hover:bg-slate-50"
            >
              <span className="block text-lg font-bold text-primary">{link.label}</span>
              <span className="block text-slate-700">{link.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Button className="mt-4" onClick={() => void signOut()}>
        Sair do painel
      </Button>
    </>
  );
}
