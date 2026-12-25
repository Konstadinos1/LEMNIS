import { CLOUDS } from '@lemnis/sdk';
import { formatMonthly } from '../../runtime/format';
import type { DeploymentRecord } from '../../runtime/protocol28Store';

/** What a service costs where it runs today, and where that is. */
export function CloudPrice({ dep: { cloud, cloudHourlyMicroUsd } }: { dep: DeploymentRecord }) {
  return (
    <>
      {formatMonthly(cloudHourlyMicroUsd)} <span className="cell-note">{CLOUDS[cloud].name}</span>
    </>
  );
}
