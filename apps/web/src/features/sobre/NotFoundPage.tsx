import { Link } from 'react-router';

export default function NotFoundPage() {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-3xl font-bold">Esta página não existe</h1>
      <p className="text-lg text-muted">O endereço pode ter sido digitado errado.</p>
      <Link
        to="/"
        className="mt-2 inline-flex min-h-14 items-center rounded-lg bg-primary px-6 text-xl font-bold text-white"
      >
        Voltar para o caixa
      </Link>
    </section>
  );
}
