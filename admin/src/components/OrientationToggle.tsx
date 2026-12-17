import { Segmented } from 'antd';
import type { Orientation } from '../types';

interface OrientationToggleProps {
  value: Orientation;
  onChange: (value: Orientation) => void;
}

export default function OrientationToggle({
  value,
  onChange,
}: OrientationToggleProps) {
  return (
    <Segmented
      value={value}
      onChange={(next) => onChange(next as Orientation)}
      options={[
        { label: 'Ландшафт (16:9)', value: 'landscape' },
        { label: 'Портрет (9:16)', value: 'portrait' },
      ]}
    />
  );
}