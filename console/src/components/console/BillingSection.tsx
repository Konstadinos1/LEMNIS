import { useState } from 'react';
import { MAX_MARKUP_PERCENT, formatUsd, savedPercent } from '@lemnis/sdk';
import { formatCycles, formatMicroUsd } from '../../runtime/format';
import { type UsageLedgerRecord, opDepositCycles, opGrantCredits, opSetMarkupBps } from '../../runtime/protocol28Store';
import { DataTable } from '../shared/DataTable';
import { Stat } from '../shared/Stat';
import type { SectionProps } from './section';

const BPS_PER_PERCENT = 100;
const SHOWN_CHARGES = 8;
const COLUMNS = [
  { label: 'Day' },
  { label: 'Service' },
  { label: 'Your cloud', numeric: true },
  { label: 'Akash provider', numeric: true },
  { label: 'You paid', numeric: true },
];

export function BillingSection({ state, persona, run }: SectionProps) {
  return (
    <div className="stack-lg">
      <AccountStats state={state} persona={persona} />
      <div className="grid-3 align-start">
        <AmountForm
          label="Credit to add, in US dollars"
          button="Add credit"
          initial="100"
          onSubmit={(usd) =>
            run(opGrantCredits(state, persona, persona.principal, usd), () => `${formatUsd(usd)} of credit added.`)
          }
        />
        <AmountForm
          label="Cycles to deposit, in trillions"
          button="Deposit cycles"
          initial="5"
          onSubmit={(trillions) => run(opDepositCycles(state, persona, trillions), () => `${trillions} trillion cycles deposited.`)}
        />
        <AmountForm
          label="Markup, in percent"
          button="Change markup"
          initial={String(state.markupBps / BPS_PER_PERCENT)}
          onSubmit={(percent) =>
            run(opSetMarkupBps(state, persona, Math.round(percent * BPS_PER_PERCENT)), () => `LEMNIS now adds ${percent}% to new deployments.`)
          }
        />
      </div>
      <ChargesPanel charges={state.usageHistory[persona.principal] ?? []} />
    </div>
  );
}

function AccountStats({ state, persona }: Pick<SectionProps, 'state' | 'persona'>) {
  const { creditsMicroUsd: credit = 0, spentMicroUsd: spent = 0, cloudEquivalentMicroUsd: cloud = 0, balanceCycles = 0 } =
    state.accounts[persona.principal] ?? {};
  return (
    <dl className="grid-4">
      <Stat label="Credit left" value={formatMicroUsd(credit)} />
      <Stat
        label="Spent so far"
        value={formatMicroUsd(spent)}
        hint={cloud > 0 ? `${savedPercent(cloud, spent)}% less than your cloud’s list price` : undefined}
      />
      <Stat
        label="Cycles"
        value={formatCycles(balanceCycles)}
        hint={`A trillion is worth about ${formatMicroUsd(state.microUsdPerTrillionCycles)}`}
      />
      <Stat
        label="LEMNIS adds"
        value={`${state.markupBps / BPS_PER_PERCENT}%`}
        hint={`To the provider’s price, ${MAX_MARKUP_PERCENT}% at most`}
      />
    </dl>
  );
}

function ChargesPanel({ charges }: { charges: UsageLedgerRecord[] }) {
  return (
    <section className="sheet sheet-pad stack-sm" aria-labelledby="charges-title">
      <h2 id="charges-title" className="panel-title">
        Charges
      </h2>
      {charges.length > SHOWN_CHARGES && (
        <p className="field-hint">
          The latest {SHOWN_CHARGES} of {charges.length}.
        </p>
      )}
      <DataTable
        caption="Charges"
        columns={COLUMNS}
        rows={charges.slice(0, SHOWN_CHARGES).map((charge) => ({
          key: charge.idempotencyKey,
          cells: [
            new Date(charge.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
            charge.service,
            formatMicroUsd(charge.cloudEquivalentMicroUsd),
            formatMicroUsd(charge.akashCostMicroUsd),
            <strong>{formatMicroUsd(charge.chargedMicroUsd)}</strong>,
          ],
        }))}
        whenEmpty="No charges yet."
      />
    </section>
  );
}

interface AmountFormProps {
  label: string;
  button: string;
  initial: string;
  onSubmit: (amount: number) => void;
}

function AmountForm({ label, button, initial, onSubmit }: AmountFormProps) {
  const [amount, setAmount] = useState(initial);
  return (
    <form
      className="sheet sheet-pad stack-sm"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(amount.trim() === '' ? NaN : Number(amount)); // Number('') is 0
      }}
    >
      <label className="field">
        <span className="field-label">{label}</span>
        <input
          type="number"
          className="input tabular"
          step="any"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </label>
      <button type="submit" className="btn btn-secondary">
        {button}
      </button>
    </form>
  );
}
