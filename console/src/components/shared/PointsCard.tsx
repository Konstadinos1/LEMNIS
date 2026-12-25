import { Check, X } from 'lucide-react';

const ICONS = {
  good: <Check size={17} className="icon-good" aria-hidden="true" />,
  bad: <X size={17} className="icon-bad" aria-hidden="true" />,
};

export function PointsCard({ title, points, tone }: { title: string; points: string[]; tone: keyof typeof ICONS }) {
  return (
    <div className="sheet sheet-pad">
      <h3 className="panel-title">{title}</h3>
      <ul className="icon-list">
        {points.map((point) => (
          <li key={point}>
            {ICONS[tone]}
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
