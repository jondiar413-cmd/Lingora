import { useRouter } from 'expo-router';
import { Button, Card, CardTitle, Muted, Screen, SectionTitle } from '../../src/components';
import { useAppStore } from '../../src/store/useAppStore';
import { st, type StudioKey } from '../../src/i18n/studioStrings';

const SECTIONS: { route: string; title: StudioKey; desc: StudioKey }[] = [
  { route: '/studio/notes', title: 'studio.notes', desc: 'studio.notesDesc' },
  { route: '/studio/decks', title: 'studio.decks', desc: 'studio.decksDesc' },
  { route: '/studio/quiz', title: 'studio.quiz', desc: 'studio.quizDesc' },
  { route: '/studio/saved', title: 'studio.saved', desc: 'studio.savedDesc' },
  { route: '/studio/review-plan', title: 'studio.reviewPlan', desc: 'studio.reviewPlanDesc' },
  { route: '/studio/text-analysis', title: 'studio.textAnalysis', desc: 'studio.textAnalysisDesc' },
];

export default function StudioHubScreen() {
  const router = useRouter();
  const locale = useAppStore((s) => s.locale);
  return (
    <Screen title={st(locale, 'studio.title')} subtitle={st(locale, 'studio.subtitle')}>
      <SectionTitle>{st(locale, 'studio.entry')}</SectionTitle>
      {SECTIONS.map((section) => (
        <Card
          key={section.route}
          onPress={() => router.push(section.route as never)}
          accessibilityLabel={st(locale, section.title)}
        >
          <CardTitle>{st(locale, section.title)}</CardTitle>
          <Muted>{st(locale, section.desc)}</Muted>
          <Button
            label={st(locale, 'common.open')} variant="secondary"
            onPress={() => router.push(section.route as never)}
          />
        </Card>
      ))}
      <Card>
        <Muted>{st(locale, 'studio.unavailableLocal')}</Muted>
      </Card>
    </Screen>
  );
}
