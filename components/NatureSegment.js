import SegmentedControl from './SegmentedControl';
import { NATURES, isNature, natureMeta } from '../lib/nature';

/**
 * Default nature for a category or sub-category. `value` is the explicit choice
 * and null means Auto, which follows `autoNature`.
 */
export default function NatureSegment({ value, autoNature, onChange }) {
  const options = [
    { key: 'auto', label: `Auto · ${natureMeta(autoNature).short}` },
    ...NATURES.map((nature) => ({ key: nature.id, label: nature.label })),
  ];
  return (
    <SegmentedControl
      compact
      options={options}
      value={isNature(value) ? value : 'auto'}
      onChange={(key) => onChange(key === 'auto' ? null : key)}
    />
  );
}
