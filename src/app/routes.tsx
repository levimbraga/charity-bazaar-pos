import { createBrowserRouter } from 'react-router';
import { CaixaPage } from '../features/caixa/CaixaPage';
import { Layout, LoadingScreen } from './Layout';

// The Caixa screen is the only eager route; everything else is lazy-loaded
// to keep the initial bundle small (spec section 3).
export const router = createBrowserRouter([
  {
    path: '/',
    Component: Layout,
    HydrateFallback: LoadingScreen,
    children: [
      { index: true, Component: CaixaPage },
      {
        path: 'abrir',
        lazy: async () => ({
          Component: (await import('../features/sessao/AbrirCaixaPage')).default,
        }),
      },
      {
        path: 'vendas',
        lazy: async () => ({ Component: (await import('../features/vendas/VendasPage')).default }),
      },
      {
        path: 'fechar',
        lazy: async () => ({
          Component: (await import('../features/sessao/FecharCaixaPage')).default,
        }),
      },
      {
        path: 'resumo/:sessionId',
        lazy: async () => ({ Component: (await import('../features/sessao/ResumoPage')).default }),
      },
      {
        path: 'etiquetas',
        lazy: async () => ({
          Component: (await import('../features/etiquetas/EtiquetasPage')).default,
        }),
      },
      {
        path: 'etiquetas/imprimir',
        lazy: async () => ({
          Component: (await import('../features/etiquetas/ImprimirEtiquetasPage')).default,
        }),
      },
      {
        path: 'config',
        lazy: async () => ({ Component: (await import('../features/config/ConfigPage')).default }),
      },
      {
        path: 'sobre',
        lazy: async () => ({ Component: (await import('../features/sobre/SobrePage')).default }),
      },
      {
        path: 'guia',
        lazy: async () => ({ Component: (await import('../features/guia/GuiaPage')).default }),
      },
      {
        path: '*',
        lazy: async () => ({ Component: (await import('../features/sobre/NotFoundPage')).default }),
      },
    ],
  },
]);
