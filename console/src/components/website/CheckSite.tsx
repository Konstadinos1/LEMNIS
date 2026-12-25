import type { ReactNode } from 'react';
import { formatDay } from '../../runtime/format';
import { type SiteCopy, SOURCE_CODE_URL, readSiteCopy } from '../../runtime/siteCopy';
import { CopyButton } from '../shared/CopyButton';
import { PointsCard } from '../shared/PointsCard';

const PUBLIC_RECORD_URL = 'https://dashboard.internetcomputer.org/canister';
const SHORT_COMMIT_LENGTH = 7;

const HOMES: Record<SiteCopy['home'], string> = {
  'internet-computer': 'The Internet Computer, a public blockchain',
  'test-network': 'A private test network on one computer',
  'web-host': 'An ordinary web server',
};

const BLOCKCHAIN_ADDS = [
  'No single operator of the network can change the site or delete it. Independent companies run it together.',
  'The network signs every file. The server that passes it on to you checks that signature first.',
  'Who controls the site, and which program serves it, is on the public record.',
];

const BLOCKCHAIN_DOES_NOT_ADD = [
  'Protection from the server in between. Whoever runs it could block the site, or change it on the way to you.',
  'A promise that the site never changes. We can publish a new version at any time; the version above says which one you are reading.',
  'A check of our prices. Each price names its source and its date.',
];

export function CheckSite() {
  const copy = readSiteCopy();
  const isOnBlockchain = copy.home !== 'web-host' || copy.onChainUrl !== null;

  return (
    <main className="container page" tabIndex={-1}>
      <div className="section-header">
        <h1 className="section-title">Check this site</h1>
        <p className="section-subtitle">
          A website can say anything about itself, and so can this one. But its code is public. Build the site yourself,
          and compare it with the copy you are reading.
        </p>
      </div>
      <div className="stack-lg">
        <AboutThisCopy copy={copy} />
        <CompareYourself copy={copy} />
        {isOnBlockchain && (
          <section className="grid-2">
            <h2 className="visually-hidden">The Internet Computer</h2>
            <PointsCard title="What the Internet Computer adds" points={BLOCKCHAIN_ADDS} tone="good" />
            <PointsCard title="What it does not add" points={BLOCKCHAIN_DOES_NOT_ADD} tone="bad" />
          </section>
        )}
      </div>
    </main>
  );
}

function AboutThisCopy({ copy: { version, home, siteId, onChainUrl } }: { copy: SiteCopy }) {
  return (
    <dl className="sheet sheet-pad facts">
      <dt>Version</dt>
      <dd>{version ? <PublicVersion {...version} /> : 'Unknown'}</dd>
      <dt>Comes from</dt>
      <dd>{HOMES[home]}</dd>
      {siteId && (
        <>
          <dt>Site ID</dt>
          <dd>
            <code>{siteId}</code>
            {home === 'internet-computer' && <PublicRecord siteId={siteId} />}
          </dd>
        </>
      )}
      {home === 'web-host' && (
        <>
          <dt>Copy on the Internet Computer</dt>
          <dd>{onChainUrl ? <TextLink href={onChainUrl}>{new URL(onChainUrl).host}</TextLink> : 'Planned'}</dd>
        </>
      )}
    </dl>
  );
}

function PublicVersion({ commit, committedAt }: { commit: string; committedAt: string }) {
  return (
    <>
      <TextLink href={`${SOURCE_CODE_URL}/commit/${commit}`}>
        <code>{commit.slice(0, SHORT_COMMIT_LENGTH)}</code>
      </TextLink>{' '}
      from {formatDay(committedAt)}
    </>
  );
}

function PublicRecord({ siteId }: { siteId: string }) {
  return (
    <>
      {' · '}
      <TextLink href={`${PUBLIC_RECORD_URL}/${siteId}`}>Public record</TextLink>
    </>
  );
}

function CompareYourself({ copy: { version } }: { copy: SiteCopy }) {
  if (!version) {
    return (
      <p className="callout callout-amber">
        This copy does not know which version it is, because it was not built from the public repository. So there is
        nothing to compare it with.
      </p>
    );
  }
  return (
    <section className="sheet sheet-pad stack-md">
      <h2 className="panel-title">Compare it yourself</h2>
      {version.hasLocalChanges && (
        <p className="callout callout-amber">
          This copy contains changes that are not public yet. The comparison will name the files that are different.
        </p>
      )}
      <ol className="steps">
        <Step id="get" title="Get the code of this version" commands={[`git clone ${SOURCE_CODE_URL}`, 'cd LEMNIS', `git checkout ${version.commit}`]}>
          You need Git and Node.js 22 or newer.
        </Step>
        <Step id="build" title="Build the site" commands={['npm ci', 'npm run build']}>
          You get the same files that we publish.
        </Step>
        <Step id="compare" title="Compare your files with this address" commands={[`npm run check:site ${window.location.origin}`]}>
          The command names every file that is different. If it finds one, please{' '}
          <TextLink href={`${SOURCE_CODE_URL}/issues`}>tell us on GitHub</TextLink>.
        </Step>
      </ol>
    </section>
  );
}

function Step({ id, title, commands, children }: { id: string; title: string; commands: string[]; children: ReactNode }) {
  const text = commands.join('\n');
  const headingId = `check-${id}`;
  return (
    <li>
      <div className="stack-sm">
        <h3 id={headingId}>{title}</h3>
        <div className="row-between">
          <p>{children}</p>
          <CopyButton text={text} describedBy={headingId} />
        </div>
        <pre className="code-block" tabIndex={0} aria-label={`Commands: ${title}`}>
          {text}
        </pre>
      </div>
    </li>
  );
}

function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="text-link" href={href}>
      {children}
    </a>
  );
}
