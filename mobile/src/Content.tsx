import { useCopy } from './copy';
import { Text } from './Typography';
import { useState } from 'react';
import { Linking } from 'react-native';
import content from '../assets/content.json';
import { Support } from './Help';
import type { Profile } from './contracts';
import { origin } from './api';
import { Badge, Button, Card, Field, Message, Page, Select, Title, s } from './ui';

export function ContentPage({ type, back, profile, online }: { profile?: Profile; online?: boolean; type: 'resources' | 'privacy' | 'terms'; back: () => void }) {
  const t = useCopy();
  const [search, setSearch] = useState('');
  const [crop,setCrop]=useState(''), [topic,setTopic]=useState('');
  const [selected, setSelected] = useState('');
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
  const entries = content.resources.filter(item => (!crop || item.crop===crop) && (!topic || item.topic===topic) &&
    ([item.title, item.crop, item.description, item.keywords, t(item.title), t(item.crop), t(item.description)].join(' ')).toLowerCase().includes(search.trim().toLowerCase()));
  if (resource) return <Page>
    <Button label="Back to Knowledge Center" tone="quiet" icon="back" onPress={() => setSelected('')} />
    <Title title={resource.title} subtitle={resource.description} />
    <Badge>{t(resource.crop)} · {t(resource.topic)}</Badge>
    {resource.sections.map(([title, text]) => <Card key={title} title={title}><Text style={s.text}>{t(text)}</Text></Card>)}
    <Card title="References">
      {resource.sources.map(([label, url]) => <Button key={url} label={label} tone="secondary" onPress={() => open(url)} />)}
      {failed && <Message text="CropWatch could not open the browser." error />}
    </Card>
  </Page>;
  return <Page><Title title="Knowledge Center" subtitle="Field observation and crop reporting resources." />
    {profile && <Support profile={profile} online={!!online} />}
    <Field label="Search crop resources" value={search} onChangeText={setSearch} />
    <Select label="Crop" value={crop} options={[{label:'All crops',value:''},...Array.from(new Set(content.resources.map(x=>x.crop)),v=>({label:v,value:v}))]} onChange={setCrop} />
    <Select label="Topic" value={topic} options={[{label:'All topics',value:''},...Array.from(new Set(content.resources.map(x=>x.topic)),v=>({label:v,value:v}))]} onChange={setTopic} />
    {entries.map(item => <Card key={item.slug} title={item.title}>
      <Badge>{t(item.crop)} · {t(item.topic)}</Badge><Text style={s.muted}>{t(item.description)}</Text>
      <Button label="Read resource" tone="secondary" onPress={() => setSelected(item.slug)} />
    </Card>)}
    {!entries.length && <Message text="No matching resources." />}
  </Page>;
}
