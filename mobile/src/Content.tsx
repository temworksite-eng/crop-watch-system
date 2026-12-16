import { OfficeSources } from './KnowledgeDesk';
import { VoiceQuery } from './VoiceNote';
import { createGuideIndex, referenceOnline, fromGuide, guideNote } from '../../public/assets/guide-search.js';
import { translate, useCopy } from './copy';
import { Text } from './Typography';
import { useState } from 'react';
import { Linking } from 'react-native';
import content from '../assets/content.json';
import { Support } from './Help';
import type { Profile } from './contracts';
import { origin } from './api';
import { Badge, Button, Card, Field, Message, Page, Select, Title, s } from './ui';

const library = createGuideIndex(content.resources,translate);

export function ContentPage({ type, back, profile, online, initialGuide }: { initialGuide?: string; profile?: Profile; online?: boolean; type: 'resources' | 'privacy' | 'terms'; back: () => void }) {
  const t = useCopy();
  const [search, setSearch] = useState('');
  const [crop,setCrop]=useState(''), [topic,setTopic]=useState('');
  const [selected, setSelected] = useState(initialGuide || '');
  const [failed, setFailed] = useState(false);
  const open = (url: string) => { void Linking.openURL(new URL(url, origin).href).catch(() => setFailed(true)); };
  if (type !== 'resources') {
    const heading = type === 'privacy' ? 'Privacy policy' : 'Terms of use';
    return <Page><Title title={heading} />
      <Card>{content.legal[type].filter(entry => entry.type !== 'h1').map((entry, index) =>
        <Text key={index} style={entry.type === 'h2' ? s.subhead : s.text} accessibilityRole={entry.type === 'h2' ? 'header' : undefined}>
          {entry.type === 'li' ? '• ' : ''}{t(entry.text)}
        </Text>)}</Card>
      <Button label="Open on the CropWatch website" tone="secondary" onPress={() => open(origin + '/' + type)} />
      <Button label="Back" tone="quiet" onPress={back} />
      {failed && <Message text="CropWatch could not open the browser." error />}
    </Page>;
  }
  const resource = content.resources.find(item => item.slug === selected);
  const results = library.search(search,{crop,topic});
  const entries = results.map(row=>row.guide) as typeof content.resources;
  const hit = search.trim() ? library.passage(search) : null;
  if (resource) return <Page>
    <Button label="Back to Knowledge Center" tone="quiet" icon="back" onPress={() => setSelected('')} />
    <Title title={resource.title} subtitle={resource.description} />
    <Badge>{t(resource.crop)} · {t(resource.topic)}</Badge>
    {resource.sections.map(([title, text]) => <Card key={title} title={title}><Text style={s.text}>{t(text)}</Text></Card>)}
    <Card title="References">
      {resource.sources.map(([label, url]) => !referenceOnline(url)
        ? <Text key={url} style={s.muted}>{label} · {t('Link unavailable')}</Text> : <Button key={url} label={label} tone="secondary" onPress={() => open(url)} />)}
      {failed && <Message text="CropWatch could not open the browser." error />}
    </Card>
  </Page>;
  return <Page><Title title="Knowledge Center" subtitle="Field observation and crop reporting resources." />
    {profile && <Support profile={profile} online={!!online} />}
    <Text style={s.muted}>{t('Search in English, Filipino or Cebuano. Try a crop and a visible sign.')}</Text>
    <Field label="Search crop resources" maxLength={100} value={search} onChangeText={setSearch} />
    <VoiceQuery value={search} change={setSearch} limit={100} />
    <Select label="Crop" value={crop} options={[{label:'All crops',value:''},...Array.from(new Set(content.resources.map(x=>x.crop).filter(name=>name!=='All crops')),v=>({label:v,value:v}))]} onChange={setCrop} />
    <Select label="Topic" value={topic} options={[{label:'All topics',value:''},...Array.from(new Set(content.resources.map(x=>x.topic)),v=>({label:v,value:v}))]} onChange={setTopic} />
    <OfficeSources {...{profile,online,open,search,crop,topic}} source={selected || undefined} clear={()=>setSelected('')} />
    {hit && hit.guide===entries[0] && <Card title={fromGuide}>
      <Text style={s.subhead}>{t(hit.guide.sections[hit.section][0])}</Text>
      <Text style={s.text}>{t(hit.guide.sections[hit.section][1])}</Text>
      <Text style={s.muted}>{t(guideNote)}</Text>
      <Button label={hit.guide.title} tone="secondary" onPress={()=>setSelected(hit.guide.slug)} />
    </Card>}
    {entries.map(item => <Card key={item.slug} title={item.title}>
      <Badge>{t(item.crop)} · {t(item.topic)}</Badge><Text style={s.muted}>{t(item.description)}</Text>
      <Button label="Read resource" tone="secondary" onPress={() => setSelected(item.slug)} />
    </Card>)}
    {!entries.length && <Message text="No matching field guides." />}
  </Page>;
}
