import { useContext, useMemo, useState } from 'react';
import { View } from 'react-native';
import { suggestQuestion, withAnswer } from '../../public/assets/fieldlens.js';
import { CopyLanguage, useCopy } from './copy';
import { Text } from './Typography';
import { Button, colors, Field, s } from './ui';

export function FieldLens({ description, change }: { description: string; change: (text: string) => void }) {
  const language = useContext(CopyLanguage);
  const question = useMemo(() => suggestQuestion(description, language), [description, language]);
  return question ? <Answer key={question} question={question} description={description} change={change} /> : null;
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
