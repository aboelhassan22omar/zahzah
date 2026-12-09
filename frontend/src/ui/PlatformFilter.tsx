import type { PlatformFilter as Value } from '../types/domain';
import { useOrbit } from '../app/OrbitContext';
import { Segmented } from '.';
import { PLATFORM_NAME } from './PlatformMark';

/** Shared across views; every view that filters by platform must show it. */
export function PlatformFilter() {
  const { platform, setPlatform, tr, locale } = useOrbit();
  return (
    <Segmented<Value>
      label={tr('Platform', 'المنصة')}
      value={platform}
      onChange={setPlatform}
      options={[
        { value: 'all', label: tr('All platforms', 'كل المنصات') },
        { value: 'facebook', label: PLATFORM_NAME.facebook[locale] },
        { value: 'instagram', label: PLATFORM_NAME.instagram[locale] },
        { value: 'tiktok', label: PLATFORM_NAME.tiktok[locale] },
      ]}
    />
  );
}
