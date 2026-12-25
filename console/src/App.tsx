import { useEffect, useRef, useState } from 'react';
import { DEFAULT_CLOUD } from '@lemnis/sdk';
import { ConsoleApp } from './components/console/ConsoleApp';
import { ArchitectureExplorer } from './components/website/ArchitectureExplorer';
import { CheckSite } from './components/website/CheckSite';
import { EstimatorStudio } from './components/website/EstimatorStudio';
import { LandingPage } from './components/website/LandingPage';
import { SiteFooter } from './components/website/SiteFooter';
import { TopNav } from './components/website/TopNav';
import { WhitepaperReader } from './components/website/WhitepaperReader';
import { manifestPresets } from './data/manifestPresets';
import { type ConsoleTab, type SiteRoute, hrefOf, readLocation } from './routes';

const PAGE_TITLES: Record<SiteRoute, string> = {
  home: 'LEMNIS: move your containers, cut your cloud bill in half',
  estimator: 'Estimator · LEMNIS',
  architecture: 'How it is built · LEMNIS',
  whitepaper: 'Whitepaper · LEMNIS',
  console: 'Demo console · LEMNIS',
  check: 'Check this site · LEMNIS',
};

export function App() {
  const [{ route, consoleTab }, setLocation] = useState(() => readLocation(window.location.hash));
  const [manifestYaml, setManifestYaml] = useState(() => manifestPresets(DEFAULT_CLOUD)[0].yaml);

  useEffect(() => {
    const handleHashChange = () => setLocation(readLocation(window.location.hash));
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useFreshPage(route, consoleTab);

  function openWith(yaml: string, nextRoute: SiteRoute, nextTab?: ConsoleTab) {
    setManifestYaml(yaml);
    window.location.hash = hrefOf(nextRoute, nextTab);
  }

  return (
    <>
      <TopNav currentRoute={route} />
      {route === 'home' && <LandingPage onOpenEstimate={(yaml) => openWith(yaml, 'estimator')} />}
      {route === 'estimator' && (
        <EstimatorStudio yaml={manifestYaml} onYamlChange={setManifestYaml} onTryInConsole={(yaml) => openWith(yaml, 'console', 'compute')} />
      )}
      {route === 'architecture' && <ArchitectureExplorer />}
      {route === 'whitepaper' && <WhitepaperReader />}
      {route === 'console' && <ConsoleApp tab={consoleTab} manifestYaml={manifestYaml} onYamlChange={setManifestYaml} />}
      {route === 'check' && <CheckSite />}
      <SiteFooter />
    </>
  );
}

/** Do what a browser does on a real page load: new title, back to the top, focus on the content. */
function useFreshPage(route: SiteRoute, consoleTab: ConsoleTab) {
  const page = hrefOf(route, consoleTab);
  const shownPage = useRef(page);
  useEffect(() => {
    document.title = PAGE_TITLES[route];
    if (shownPage.current === page) return;
    shownPage.current = page;
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.querySelector('main')?.focus({ preventScroll: true });
  }, [route, page]);
}
