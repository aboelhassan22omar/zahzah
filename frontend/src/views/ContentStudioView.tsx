import { useState } from 'react';
import { useOrbit } from '../app/OrbitContext';
import { PageHeader, Tabs } from '../ui';
import { countAr } from '../lib/format';
import { NextDays } from './content/NextDays';
import { Published } from './content/Published';
import { isQueued, needsReview } from './content/posts';

type Section = 'queue' | 'published';

export default function ContentStudioView() {
  const { state, inScope, tr } = useOrbit();
  const [section, setSection] = useState<Section>('queue');
  const posts = inScope(state.posts);
  const waiting = posts.filter(needsReview).length;
  const queued = posts.filter(isQueued).length;

  return (
    <>
      <PageHeader
        title={tr('Posts', 'البوستات')}
        description={
          waiting
            ? tr(`${waiting} ${waiting === 1 ? 'post needs' : 'posts need'} your yes. Nothing goes out without it.`, `${countAr(waiting, 'بوست واحد محتاج', 'بوستين محتاجين', 'بوستات محتاجين', 'بوست محتاجين')} موافقتك. مفيش حاجة بتنزل من غيرها.`)
            : queued
              ? tr('All set. They go out by themselves.', 'كله تمام، هينزلوا لوحدهم في معادهم.')
              : undefined
        }
      />
      <Tabs<Section>
        label={tr('Posts', 'البوستات')}
        value={section}
        onChange={setSection}
        options={[
          { value: 'queue', label: <span className="text-base">{tr('Coming up', 'اللي جاي')}</span> },
          { value: 'published', label: <span className="text-base">{tr('Published', 'اللي نزل')}</span> },
        ]}
      />
      {section === 'queue' ? <NextDays showPublished={() => setSection('published')} /> : <Published showQueue={() => setSection('queue')} />}
    </>
  );
}
