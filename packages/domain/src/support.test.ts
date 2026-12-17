import { describe, expect, it } from 'vitest';
import { parseWith, SettingsUpdateSchema } from './schemas';
import {
  EMPTY_SUPPORT,
  callLink,
  hasSupport,
  isValidSupportPhone,
  supportMessage,
  supportOrEmpty,
  supportPhoneDigits,
  whatsappLink,
  type SupportContact,
} from './support';

// Fictitious contact: the real one is only ever typed in the panel.
const CONTACT: SupportContact = {
  name: 'Suporte',
  whatsapp: '(11) 90000-0000',
  hours: 'sábados, das 9h às 17h',
  showCall: false,
};

describe('support phone', () => {
  it('adds the country code to a Brazilian number with area code', () => {
    expect(supportPhoneDigits('(11) 90000-0000')).toBe('5511900000000');
    expect(supportPhoneDigits('11 3000-0000')).toBe('551130000000');
    expect(supportPhoneDigits('+55 (11) 90000-0000')).toBe('5511900000000');
  });

  it('refuses what cannot be a full number, but accepts an empty one', () => {
    expect(supportPhoneDigits('90000-0000')).toBeNull();
    expect(supportPhoneDigits('')).toBeNull();
    expect(supportPhoneDigits('+1 212 555 0100 99')).toBeNull();
    expect(isValidSupportPhone('')).toBe(true);
    expect(isValidSupportPhone('9000')).toBe(false);
  });
});

describe('links', () => {
  it('opens WhatsApp with the number and the message naming the register', () => {
    const link = whatsappLink(CONTACT, 'Caixa 2');
    expect(link).toBe(
      `https://wa.me/5511900000000?text=${encodeURIComponent('Bazar – problema no Caixa 2: ')}`,
    );
    expect(decodeURIComponent(link!.split('?text=')[1]!)).toBe('Bazar – problema no Caixa 2: ');
    expect(supportMessage('  ')).toBe('Bazar – problema no caixa: ');
  });

  it('has no WhatsApp link without a number', () => {
    expect(whatsappLink({ ...CONTACT, whatsapp: '' }, 'Caixa 1')).toBeNull();
  });

  it('offers a call only when the panel turned it on', () => {
    expect(callLink(CONTACT)).toBeNull();
    expect(callLink({ ...CONTACT, showCall: true })).toBe('tel:+5511900000000');
    expect(callLink({ ...CONTACT, showCall: true, whatsapp: '' })).toBeNull();
  });
});

describe('empty contact', () => {
  it('is the default, also for what an older terminal stored', () => {
    expect(hasSupport(EMPTY_SUPPORT)).toBe(false);
    expect(supportOrEmpty(undefined)).toEqual(EMPTY_SUPPORT);
    expect(supportOrEmpty({ name: 'Suporte' })).toEqual({ ...EMPTY_SUPPORT, name: 'Suporte' });
    expect(hasSupport(CONTACT)).toBe(true);
    expect(hasSupport({ ...EMPTY_SUPPORT, whatsapp: CONTACT.whatsapp })).toBe(true);
  });
});

describe('the panel sends it', () => {
  it('accepts a full or empty contact and refuses a broken number', () => {
    const parse = (support: unknown) => parseWith(SettingsUpdateSchema, { support });
    expect(parse(CONTACT)).toEqual({ ok: true, value: { support: CONTACT } });
    expect(parse(EMPTY_SUPPORT).ok).toBe(true);
    expect(parse({ ...CONTACT, name: '  Suporte  ' })).toMatchObject({
      ok: true,
      value: { support: { name: 'Suporte' } },
    });
    expect(parse({ ...CONTACT, whatsapp: '1234' }).ok).toBe(false);
    expect(parse({ ...CONTACT, showCall: 'sim' }).ok).toBe(false);
    expect(parse({ ...CONTACT, name: 'x'.repeat(61) }).ok).toBe(false);
  });
});
