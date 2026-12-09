import {
  dayKeyOfCashDay,
  formatDayKey,
  isMonthKey,
  localDayKey,
  monthOfDay,
  weekdayName,
} from '@charity-bazaar-pos/domain/dates';
import { Link, useSearchParams } from 'react-router';
import { formatBRL, nowIso } from '../../lib/format';
import { adminApi } from '../adminApi';
import { dayState, differenceText, salesAndPieces } from '../adminText';
import { ForgottenDays, MonthSwitcher } from '../parts';
import { DayStateBadge, PageTitle, QueryView } from '../ui';
import { useAdminData } from '../useAdminData';

/** Every cash day of a month, the newest first. Tap one to see it whole. */
export default function DaysPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('m');
  const month = isMonthKey(requested) ? requested : monthOfDay(localDayKey(nowIso()));
  const query = useAdminData(`days:${month}`, async () => {
    const [monthData, today] = await Promise.all([adminApi.month(month), adminApi.today()]);
    return { days: monthData.days, forgotten: today.forgotten, serverTime: monthData.serverTime };
  });
  const now = query.result.state === 'ready' ? query.result.data.serverTime : nowIso();

  return (
    <>
      <PageTitle title="Dias">
        <p>Cada dia de caixa, com as vendas e a conferência do fechamento.</p>
      </PageTitle>
      <MonthSwitcher month={month} now={now} onChange={(next) => setParams({ m: next })} />
      <QueryView query={query}>
        {({ days, forgotten }) => (
          <>
            <ForgottenDays days={forgotten} />
            {days.length === 0 ? (
              <p className="rounded-lg border border-line bg-white px-4 py-6 text-center text-lg text-slate-700">
                Nenhum dia de caixa neste mês.
              </p>
            ) : (
              <ul className="space-y-2" data-testid="days-list">
                {[...days].reverse().map(({ day, summary }) => {
                  const key = dayKeyOfCashDay(day.id);
                  const late = summary.late.salesCount;
                  return (
                    <li key={day.id}>
                      <Link
                        to={`/dias/${day.id}`}
                        className="block rounded-lg border border-line bg-white px-3 py-2 hover:bg-slate-50"
                      >
                        <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <strong className="text-lg">
                            {formatDayKey(key)} · {weekdayName(key)}
                          </strong>
                          <span className="money text-lg font-bold">
                            {formatBRL(summary.grossCents)}
                          </span>
                        </p>
                        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
                          <DayStateBadge state={dayState(day)} />
                          <span>{salesAndPieces(summary)}</span>
                          {day.closedAt !== null && (
                            <span>Caixa: {differenceText(summary.cash.differenceCents)}</span>
                          )}
                          {late > 0 && (
                            <span>
                              {late} {late === 1 ? 'venda' : 'vendas'} após o fechamento
                            </span>
                          )}
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </QueryView>
    </>
  );
}
