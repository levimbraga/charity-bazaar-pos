// "Algo deu errado?": the plan B of the register and who to call when it does
// not solve. The contact is chosen in the admin panel (Configurações → Suporte
// técnico) and reaches the terminals by sync; nothing about it lives in the code.

/** Who answers when something breaks during the bazaar. Empty until the panel says otherwise. */
export interface SupportContact {
  name: string;
  /** As typed in the panel: "(11) 90000-0000". The links are made from its digits. */
  whatsapp: string;
  /** Optional: "sábados, das 9h às 17h". */
  hours: string;
  /** Show "Ligar" as a second option. Off by default: a message does not interrupt anyone. */
  showCall: boolean;
}

export const EMPTY_SUPPORT: SupportContact = { name: '', whatsapp: '', hours: '', showCall: false };

export const SUPPORT_NAME_MAX = 60;
export const SUPPORT_HOURS_MAX = 60;
export const SUPPORT_PHONE_MAX = 30;

/** What the screen says when nobody was set as the contact. */
export const SUPPORT_FALLBACK = 'Fale com a coordenação do bazar.';

/**
 * The plan B, in the order a person should try it. The same text is on the "?"
 * screen, on the printed guide and in docs/pt-BR/guia-do-operador.md (a test checks).
 */
export const TROUBLE_STEPS: readonly { problem: string; action: string }[] = [
  { problem: 'O leitor não lê?', action: 'Use os botões de valor na tela.' },
  {
    problem: 'Sem internet?',
    action: 'Continue vendendo. O sistema envia as vendas depois, sozinho.',
  },
  {
    problem: 'Um computador travou?',
    action: 'Use os outros caixas. As vendas dele estão guardadas nele.',
  },
  {
    problem: 'Nada funciona?',
    action:
      'Volte ao caderno: anote cada venda (peças, valor e pagamento) para registrar depois. A fila nunca para por causa do sistema.',
  },
];

/**
 * The digits of a Brazilian number with the country code: "(11) 90000-0000" ->
 * "5511900000000". Null when it cannot be a phone (wa.me needs the full number).
 */
export function supportPhoneDigits(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) return digits;
  return null;
}

/** "" is a valid answer: the contact is optional. */
export function isValidSupportPhone(phone: string): boolean {
  return phone.trim() === '' || supportPhoneDigits(phone) !== null;
}

/** The start of the message; the operator writes the rest. */
export function supportMessage(terminalName: string): string {
  return `Bazar – problema no ${terminalName.trim() || 'caixa'}: `;
}

/** https://wa.me/… with the message already written, or null without a number. */
export function whatsappLink(contact: SupportContact, terminalName: string): string | null {
  const digits = supportPhoneDigits(contact.whatsapp);
  if (digits === null) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(supportMessage(terminalName))}`;
}

/** tel:+55… only when the panel asked for it. */
export function callLink(contact: SupportContact): string | null {
  if (!contact.showCall) return null;
  const digits = supportPhoneDigits(contact.whatsapp);
  return digits === null ? null : `tel:+${digits}`;
}

/** Is there anyone to call? Without it the screen says SUPPORT_FALLBACK. */
export function hasSupport(contact: SupportContact): boolean {
  return contact.name.trim() !== '' || supportPhoneDigits(contact.whatsapp) !== null;
}

/** Whatever a terminal stored (an older version did not have it) as a full contact. */
export function supportOrEmpty(value: Partial<SupportContact> | null | undefined): SupportContact {
  return { ...EMPTY_SUPPORT, ...(value ?? {}) };
}
