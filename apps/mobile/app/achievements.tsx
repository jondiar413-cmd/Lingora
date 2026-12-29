import { Screen } from '../src/components';
import { useAppStore } from '../src/store/useAppStore';
import { translate } from '../src/i18n';
import { GamificationCards } from '../src/features/progress/GamificationCards';

/** Full gamification surface: badges, weekly goal, challenges, leaderboard. */
export default function AchievementsScreen() {
  const locale = useAppStore((s) => s.locale);
  return (
    <Screen title={translate(locale, 'game.achievements')}
      subtitle={translate(locale, 'game.entryDesc')}>
      <GamificationCards variant="full" />
    </Screen>
  );
}
