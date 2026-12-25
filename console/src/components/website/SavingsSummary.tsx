import { type ProjectSavingsEstimate, formatUsd } from '@lemnis/sdk';
import { PriceBars } from '../shared/PriceBars';

/** The answer people came for, next to the AWS price that is hardest to beat. */
export function SavingsSummary({ estimate }: { estimate: ProjectSavingsEstimate }) {
  const saved = estimate.totalSavedMonthlyUsd;
  return (
    <div className="stack-sm">
      <PriceBars
        bars={[
          { label: 'AWS, on demand', usd: estimate.totalCloudMonthlyUsd },
          { label: 'AWS, with a 3-year commitment', usd: estimate.totalCloudThreeYearMonthlyUsd ?? 0 },
          { label: 'LEMNIS, estimated', usd: estimate.totalLemnisMonthlyUsd, isLemnis: true },
        ]}
      />
      <p role="status" className="savings-headline">
        {saved > 0 ? (
          <>
            Save about <strong className="tabular">{formatUsd(saved)}</strong> a month (
            <span className="tabular">{estimate.totalSavedPercent}%</span>)
          </>
        ) : (
          <>
            AWS would be cheaper, by about <strong className="tabular">{formatUsd(-saved)}</strong> a month
          </>
        )}
      </p>
    </div>
  );
}
