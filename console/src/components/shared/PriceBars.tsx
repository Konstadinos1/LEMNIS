import { formatUsd } from '@lemnis/sdk';

export interface PriceBar {
  label: string;
  usd: number;
  isLemnis?: boolean;
}

/** Prices on one scale. Each bar is labelled with its amount, so the bars themselves are decoration. */
export function PriceBars({ bars }: { bars: readonly PriceBar[] }) {
  const highest = Math.max(...bars.map((bar) => bar.usd), Number.MIN_VALUE);
  return (
    <dl className="price-bars">
      {bars.map(({ label, usd, isLemnis }) => (
        <div key={label} className={isLemnis ? 'price-bar is-lemnis' : 'price-bar'}>
          <dt>{label}</dt>
          <dd>
            <span className="tabular">{formatUsd(usd)}</span>
            <span className="price-bar-track" aria-hidden="true">
              <span style={{ width: `${(usd / highest) * 100}%` }} />
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
