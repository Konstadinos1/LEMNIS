import { hrefOf } from '../../routes';

const SOURCE_CODE_URL = 'https://github.com/Konstadinos1/LEMNIS';

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <p>LEMNIS is open source under the Apache 2.0 license.</p>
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
        </nav>
      </div>
    </footer>
  );
}
