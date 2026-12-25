import { ArrowRight, Check } from 'lucide-react';
import {
  CLOUDS,
  DEFAULT_MARKUP_PERCENT,
  FILE_STORAGE_COMPARISON,
  MAX_MARKUP_PERCENT,
  USD_PER_TRILLION_CYCLES,
  fargateEstimate,
  formatUsd,
} from '@lemnis/sdk';
import { AKASH_CHECKED, BELOW_PROMISE, CHEAPER_WITH_CONTRACT, PRICE_LISTS, savedOn } from '../../data/savings';
import { hrefOf } from '../../routes';
import { PointsCard } from '../shared/PointsCard';
import { ReferencePriceTable } from './ReferencePriceTable';
import { SavingsCalculator } from './SavingsCalculator';

const HEADLINE_FACTS = [
  { value: savedOn('web-api'), label: 'estimated saving on a small web API, against the cheapest server that fits on AWS, Azure or Google Cloud' },
  { value: savedOn('h100'), label: 'estimated saving on one NVIDIA H100 GPU' },
  { value: `${DEFAULT_MARKUP_PERCENT}%`, label: `added to the provider's price for LEMNIS. The code allows ${MAX_MARKUP_PERCENT}% at most` },
];

const STEPS = [
  {
    title: 'Describe your containers',
    text: 'List your images, CPU and memory in one lemnis.yaml file. You see the saving before anything runs.',
  },
  {
    title: 'Providers bid, your limit decides',
    text: 'Data centers on the Akash marketplace offer a price. The best one below your limit gets the job; the others are refused.',
  },
  {
    title: 'The rules are public code',
    text: 'Your price limit, our markup ceiling and your team’s permissions are enforced by five open-source programs built for the Internet Computer.',
  },
];

/** What the first GiB after the free amount costs at each cloud. */
const TRAFFIC_PRICES = Object.values(CLOUDS).map(({ internetTiers }) => internetTiers.find(({ perGiB }) => perGiB > 0)?.perGiB ?? 0);

const FITS = [
  'Web APIs, websites and background workers that run in Docker',
  'AI inference on NVIDIA H100 and A100 GPUs',
  `Services with a lot of traffic. The big clouds charge ${formatUsd(Math.min(...TRAFFIC_PRICES))} to ${formatUsd(Math.max(...TRAFFIC_PRICES))} per GiB; Akash’s standard price list has no charge for it`,
];

const DOES_NOT_FIT = [
  'Databases and file storage. Leave them where they are; the estimate counts what your cloud charges to read from them',
  'Passwords and keys in settings. A provider can read what runs on its machines, so keep them in a secrets manager',
  'Work that needs a compliance contract, such as HIPAA. LEMNIS does not offer one',
];

const TRILLION = 1e12;
const PLANS = [
  { name: 'Free', price: '$0', cycles: 0.1 * TRILLION, credit: '$2 to try Akash', perks: ['Estimator and Akash file', '1 team, 3 deployments'] },
  { name: 'Indie', price: '$9', cycles: 5 * TRILLION, credit: '$9 of compute', perks: ['Half-price limit on every deployment', 'Invite codes for the command line'] },
  { name: 'Pro', price: '$29', cycles: 20 * TRILLION, credit: '$29 of compute', perks: ['5 people with their own roles', 'Itemized usage history'] },
  { name: 'Team', price: '$99', cycles: 100 * TRILLION, credit: '$99 of compute', perks: ['20 people with their own roles', 'Choice of region'] },
];

export function LandingPage({ onOpenEstimate }: { onOpenEstimate: (yaml: string) => void }) {
  return (
    <main tabIndex={-1}>
      <Hero onOpenEstimate={onOpenEstimate} />
      <HowItWorks />
      <Prices />
      <Fit />
      <Plans />
    </main>
  );
}

function Hero({ onOpenEstimate }: { onOpenEstimate: (yaml: string) => void }) {
  return (
    <section className="hero">
      <div className="container hero-grid">
        <div className="hero-text">
          <h1 className="hero-title">
            <span>Move your containers.</span> <span>Cut your cloud bill in half.</span>
          </h1>
          <p className="hero-lead">
            LEMNIS runs the Docker images you already have on Akash, a marketplace where data centers bid for your work.
            Your price limit is half of what your cloud charges. If nobody bids below it, nothing runs.
          </p>
          <p className="status-note">
            <strong>In development.</strong> The estimator and the demo console work today. Real deployments are not open
            yet.
          </p>
          <div className="hero-actions">
            <a id="hero-open-estimator" className="btn btn-accent" href={hrefOf('estimator')}>
              Estimate all your services <ArrowRight size={16} aria-hidden="true" />
            </a>
            <a id="hero-open-console" className="btn btn-secondary" href={hrefOf('console')}>
              Try the demo console
            </a>
          </div>
        </div>
        <SavingsCalculator onOpenEstimate={onOpenEstimate} />
      </div>
      <dl className="container hero-facts">
        {HEADLINE_FACTS.map(({ value, label }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function HowItWorks() {
  return (
    <section className="section">
      <div className="container split">
        <img
          src="./lemnis-servers.webp"
          width={1200}
          height={620}
          loading="lazy"
          alt="Small servers wired together in the shape of an infinity sign"
          className="section-image"
        />
        <div>
          <h2 className="section-title">How it works</h2>
          <ol className="steps">
            {STEPS.map(({ title, text }) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Prices() {
  const fargate = fargateEstimate();
  return (
    <section className="section">
      <div className="container stack-md">
        <div className="section-header">
          <h2 className="section-title">What you would pay each month</h2>
          <p className="section-subtitle">
            List prices without a contract: {PRICE_LISTS}. LEMNIS estimates use Akash prices checked {AKASH_CHECKED} and
            include our {DEFAULT_MARKUP_PERCENT}% markup. They stay estimates until a provider bids.
          </p>
        </div>
        <div className="sheet">
          <ReferencePriceTable caption="What you would pay each month" />
        </div>
        <p className="section-subtitle">
          Containers on AWS Fargate cost more than servers: a worker with {fargate.size} is {formatUsd(fargate.monthlyUsd)}{' '}
          a month there and about {formatUsd(fargate.lemnisMonthlyUsd)} with LEMNIS, {fargate.savedPercent}% less. Azure
          Container Apps and Google Cloud Run are not compared yet.
        </p>
        <WhenToStay />
      </div>
    </section>
  );
}

function WhenToStay() {
  const { gib, s3MonthlyUsd, icpMonthlyUsd } = FILE_STORAGE_COMPARISON;
  return (
    <div className="callout callout-amber">
      <div>
        <h3>When your cloud is the better choice</h3>
        <ul>
          <li>You can sign up for three years. {CHEAPER_WITH_CONTRACT}.</li>
          <li>
            LEMNIS would save you less than half: {BELOW_PROMISE}. It then runs only if a provider bids lower or you accept
            a smaller saving.
          </li>
          <li>
            You store files: {gib} GiB costs {formatUsd(s3MonthlyUsd)} on Amazon S3 and about {formatUsd(icpMonthlyUsd)} on
            the Internet Computer. LEMNIS does not sell file storage.
          </li>
        </ul>
      </div>
    </div>
  );
}

function Fit() {
  return (
    <section className="section">
      <div className="container">
        <h2 className="section-title">Is it right for you?</h2>
        <div className="grid-2">
          <PointsCard title="Good to move" points={FITS} tone="good" />
          <PointsCard title="Better left where it is" points={DOES_NOT_FIT} tone="bad" />
        </div>
      </div>
    </section>
  );
}

function Plans() {
  return (
    <section className="section">
      <div className="container">
        <div className="section-header">
          <h2 className="section-title">Planned plans, not on sale yet</h2>
          <p className="section-subtitle">
            What we expect to charge at launch. Cycles pay for the programs on the Internet Computer. Prices can still
            change.
          </p>
        </div>
        <div className="grid-4">
          {PLANS.map(({ name, price, cycles, credit, perks }) => (
            <div key={name} className="sheet sheet-pad stack-sm">
              <h3 className="plan-name">
                {name} <span className="tabular">{price} a month</span>
              </h3>
              <ul className="icon-list">
                {[credit, describeCycles(cycles), ...perks].map((perk) => (
                  <li key={perk}>
                    <Check size={15} className="icon-good" aria-hidden="true" />
                    <span>{perk}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function describeCycles(cycles: number): string {
  const amount = cycles < TRILLION ? `${cycles / 1e9} billion` : `${cycles / TRILLION} trillion`;
  const usd = (cycles / TRILLION) * USD_PER_TRILLION_CYCLES;
  return `${amount} cycles, worth about ${formatUsd(usd)}`;
}
