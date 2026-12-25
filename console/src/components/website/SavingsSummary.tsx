import { type ProjectSavingsEstimate, cloudNames, formatUsd, listPriceName } from '@lemnis/sdk';
import { type PriceBar, PriceBars } from '../shared/PriceBars';

/** The answer people came for, next to the contract price that is hardest to beat. */
export function SavingsSummary({ estimate }: { estimate: ProjectSavingsEstimate }) {
  const saved = estimate.totalSavedMonthlyUsd;
  return (
    <div className="stack-sm">
      <PriceBars bars={barsOf(estimate)} />
      <p role="status" className="savings-headline">
        {saved > 0 ? (
          <>
            Save about <strong className="tabular">{formatUsd(saved)}</strong> a month (
            <span className="tabular">{estimate.totalSavedPercent}%</span>)
          </>
        ) : (
          <>
            {namesOf(estimate)} would be cheaper, by about <strong className="tabular">{formatUsd(-saved)}</strong> a month
          </>
        )}
      </p>
    </div>
  );
}

function barsOf(estimate: ProjectSavingsEstimate): PriceBar[] {
  const threeYears = estimate.totalCloudThreeYearMonthlyUsd;
  const listPrice = listPriceName(estimate.clouds.map(({ cloud }) => cloud));
  return [
    { label: `${namesOf(estimate)}, ${listPrice}`, usd: estimate.totalCloudMonthlyUsd },
    ...(threeYears === null ? [] : [{ label: `${namesOf(estimate)}, 3-year plan`, usd: threeYears }]),
    { label: 'LEMNIS, estimated', usd: estimate.totalLemnisMonthlyUsd, isLemnis: true },
  ];
}

function namesOf({ clouds }: ProjectSavingsEstimate): string {
  return cloudNames(clouds.map(({ cloud }) => cloud));
}
