import { Download } from 'lucide-react';

interface DownloadButtonProps {
  filename: string;
  content: string;
}

export function DownloadButton({ filename, content }: DownloadButtonProps) {
  return (
    <button type="button" className="btn btn-ghost btn-sm align-self-start" onClick={() => download(filename, content)}>
      <Download size={14} aria-hidden="true" /> Download <span className="visually-hidden">{filename}</span>
    </button>
  );
}

function download(filename: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/yaml;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
