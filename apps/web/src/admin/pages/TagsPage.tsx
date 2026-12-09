import {
  TAG_CONTACT_MAX,
  TAG_HEIGHT_RANGE_MM,
  TAG_WIDTH_RANGE_MM,
} from '@charity-bazaar-pos/domain/schemas';
import type { SharedSettings } from '@charity-bazaar-pos/domain/sync';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../components/Button';
import { useToast } from '../../components/toastContext';
import { TagArtBuilder } from '../../tagArt/TagArtBuilder';
import { settingsProblems } from '../../tagArt/buildTag';
import { adminApi } from '../adminApi';
import { adminErrorMessage } from '../adminText';
import { Card, PageTitle, QueryView } from '../ui';
import { useAdminData } from '../useAdminData';

const showMm = (value: number) => String(value).replace('.', ',');

/** "49,8" or "49.8"; null when it is not a size the server accepts. */
function parseMm(text: string, range: { min: number; max: number }): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean);
  return value >= range.min && value <= range.max ? value : null;
}

function TagForm({ settings, onSaved }: { settings: SharedSettings; onSaved: () => void }) {
  const toast = useToast();
  const id = useId();
  const [contacts, setContacts] = useState(settings.contacts);
  const [width, setWidth] = useState(showMm(settings.tagWidthMm));
  const [height, setHeight] = useState(showMm(settings.tagHeightMm));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const tagWidthMm = parseMm(width, TAG_WIDTH_RANGE_MM);
    const tagHeightMm = parseMm(height, TAG_HEIGHT_RANGE_MM);
    if (tagWidthMm === null) {
      return setErrors([
        `A largura vai de ${TAG_WIDTH_RANGE_MM.min} a ${TAG_WIDTH_RANGE_MM.max} mm.`,
      ]);
    }
    if (tagHeightMm === null) {
      return setErrors([
        `A altura vai de ${TAG_HEIGHT_RANGE_MM.min} a ${TAG_HEIGHT_RANGE_MM.max} mm.`,
      ]);
    }
    const changes = { contacts, tagWidthMm, tagHeightMm };
    const problems = settingsProblems(changes);
    if (problems.length > 0) return setErrors(problems);
    setBusy(true);
    try {
      await adminApi.updateSettings(changes);
      setErrors([]);
      toast.show({
        kind: 'success',
        message: 'Salvo. Baixe a arte de novo para ela sair com a mudança.',
        durationMs: 7000,
      });
      onSaved();
    } catch (failure) {
      setErrors([adminErrorMessage(failure)]);
    } finally {
      setBusy(false);
    }
  }

  const field = (
    key: string,
    label: string,
    value: string,
    set: (value: string) => void,
    inputMode: 'text' | 'decimal' = 'text',
  ) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="mb-1 block font-semibold">
        {label}
      </label>
      <input
        id={`${id}-${key}`}
        type="text"
        inputMode={inputMode}
        autoComplete="off"
        maxLength={inputMode === 'decimal' ? 6 : TAG_CONTACT_MAX}
        value={value}
        onChange={(event) => {
          set(event.target.value);
          setErrors([]);
        }}
        className="min-h-12 w-full rounded-lg border-2 border-slate-400 px-3 text-lg"
      />
    </div>
  );

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-3">
      {field('whatsapp', 'WhatsApp', contacts.whatsapp, (whatsapp) =>
        setContacts({ ...contacts, whatsapp }),
      )}
      {field('facebook', 'Facebook', contacts.facebook, (facebook) =>
        setContacts({ ...contacts, facebook }),
      )}
      {field('instagram', 'Instagram', contacts.instagram, (instagram) =>
        setContacts({ ...contacts, instagram }),
      )}
      <p className="text-sm text-muted">Deixe em branco o contato que não deve sair na tag.</p>
      <div className="grid grid-cols-2 gap-3">
        {field('width', 'Largura (mm)', width, setWidth, 'decimal')}
        {field('height', 'Altura (mm)', height, setHeight, 'decimal')}
      </div>
      <p className="text-sm text-muted">
        A tag de hoje tem 49,8 × 84,9 mm. Só mude a medida se a gráfica mudar o tamanho da tag.
      </p>
      {errors.length > 0 && (
        <div role="alert" className="font-semibold text-danger">
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}
      <Button type="submit" variant="primary" disabled={busy}>
        Salvar contatos e medida
      </Button>
    </form>
  );
}

export default function TagsPage() {
  const settings = useAdminData('settings', adminApi.settings);
  const tiers = useAdminData('tiers', adminApi.tiers);
  return (
    <>
      <PageTitle title="Tags da gráfica">
        <p>O verso da tag, no tamanho real, com o valor e o código de barras.</p>
      </PageTitle>
      <QueryView query={settings}>
        {({ settings: saved }) => (
          <div className="space-y-3">
            <Card>
              <QueryView query={tiers}>
                {(data) => <TagArtBuilder tiers={data.tiers} settings={saved} />}
              </QueryView>
            </Card>
            <Card title="Contatos e medida da tag">
              <TagForm settings={saved} onSaved={() => void settings.reload()} />
            </Card>
          </div>
        )}
      </QueryView>
    </>
  );
}
