import { CopyButton } from '../shared/CopyButton';
import { DownloadButton } from './DownloadButton';

export function AkashFile({ sdl, project }: { sdl: string; project: string }) {
  return (
    <div className="stack-sm">
      <div className="row-between">
        <p className="field-hint">
          The request LEMNIS would publish on Akash, with your price limits in it.
        </p>
        <div className="row-wrap">
          <CopyButton text={sdl} />
          <DownloadButton filename={`${project}.sdl.yaml`} content={sdl} />
        </div>
      </div>
      <pre className="code-block" tabIndex={0} aria-label="File for Akash">
        {sdl}
      </pre>
    </div>
  );
}
