import { hrefOf } from '../../routes';
import { SOURCE_CODE_URL, readSiteCopy } from '../../runtime/siteCopy';

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <p>
          LEMNIS is open source under the Apache 2.0 license.
          {readSiteCopy().home === 'internet-computer' && ' This page came from the Internet Computer.'}
        </p>
        <nav aria-label="Footer" className="row-wrap">
          <a className="btn btn-ghost btn-sm" href={hrefOf('estimator')}>
            Estimator
          </a>
          <a className="btn btn-ghost btn-sm" href={hrefOf('whitepaper')}>
            Whitepaper
          </a>
          <a className="btn btn-ghost btn-sm" href={SOURCE_CODE_URL}>
            Source code on GitHub
          </a>
          <a className="btn btn-ghost btn-sm" href={hrefOf('check')}>
            Check this site
          </a>
        </nav>
      </div>
    </footer>
  );
}
