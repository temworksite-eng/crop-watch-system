import { studyPrompt } from '../../public/assets/fieldlens-study.js';
import { referenceOnline } from '../../public/assets/guide-search.js';
import { useContext, useMemo, useState } from 'react';
import { Linking, View } from 'react-native';
import { guideSlug, reportedAnswer, suggestQuestion, withAnswer } from '../../public/assets/fieldlens.js';
import { CopyLanguage, useCopy } from './copy';
import { Text } from './Typography';
import content from '../assets/content.json';
import { origin } from './api';
import { Button, colors, Field, Message, s } from './ui';

export function FieldLens({ crop, description, change, study }: {
  crop: string; description: string; change: (text: string) => void; study?: {trial?:string;question?:string|null};
}) {
  const language = useContext(CopyLanguage);
  const question = useMemo(() => study ? studyPrompt(study,description,language) : suggestQuestion(description, language), [description, language, study]);
  const slug = guideSlug(crop, question || reportedAnswer(description)?.question);
  return <>
    {question && <Answer key={question} question={question} description={description} change={change} />}
    <FieldGuide key={slug} slug={slug} />
  </>;
}

export function FieldGuide({ slug }: { slug: string }) {
  const t = useCopy();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const guide = content.resources.find(row => row.slug === slug);
  if (!guide) return null;
  async function follow(url: string) {
    setFailed(false);
    try { await Linking.openURL(new URL(url, origin).href); }
    catch { setFailed(true); }
  }
  return <View style={{ gap:10 }}>
    <Button label={open ? 'Close field guide' : 'FieldLens · Field guide'} tone="secondary" onPress={() => setOpen(!open)} />
    {open && <>
      <Text style={s.subhead}>{t(guide.title)}</Text>
      {guide.sections.map(([title,text]) => <View key={title} style={{gap:4}}>
        <Text style={s.label}>{t(title)}</Text><Text style={s.text}>{t(text)}</Text>
      </View>)}
      <Text style={s.label}>{t('References')}</Text>
      {guide.sources.map(([label,url]) => !referenceOnline(url)
        ? <Text key={url} style={s.muted}>{label} · {t('Link unavailable')}</Text> : <Button key={url} label={label} tone="quiet" onPress={() => follow(url)} />)}
      {failed && <Message text="Could not open this reference." error />}
    </>}
  </View>;
}

function Answer({ question, description, change }: {
  question: string; description: string; change: (text: string) => void;
}) {
  const [answer, setAnswer] = useState('');
  const t = useCopy();
  const next = withAnswer(description, question, answer);
  return <View style={{ backgroundColor: colors.sage, gap: 8, padding: 14, borderRadius: 14 }}>
    <Text style={s.muted}>{t('FieldLens · Optional question')}</Text>
    <Field label={question} value={answer} onChangeText={setAnswer} maxLength={300} placeholder="Your answer" />
    <Text style={s.muted}>{t('Add your answer to include it in the report. You can edit it before submitting.')}</Text>
    {!!answer.trim() && !next && <Text style={{ color: colors.danger }}>{t('Shorten your answer or observation to fit 2,000 characters.')}</Text>}
    <Button label="Add to observation" disabled={!next} onPress={() => { if (next) change(next); }} />
  </View>;
}
