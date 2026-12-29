import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { radius, spacing } from '@lingora/design-tokens';
import {
  Body, Button, Card, CardTitle, ChipRow, Muted, ProgressBar, Screen,
  SectionTitle, StateView, TextField, ToggleRow,
} from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore } from '../../src/store/useAppStore';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useIsOnline } from '../../src/lib/api';
import { format, translate, type TranslationKey } from '../../src/i18n';
import type { ApiResult, UnavailableReason } from '../../src/lib/apiResult';
import {
  communityApi, DEFAULT_PRIVACY,
  type CommunityUser, type Conversation, type FriendRequest, type Group,
  type GroupChallenge, type LeaderboardEntry, type Message,
  type PrivacySettings, type SharedContent, type Visibility,
} from '../../src/features/community/communityApi';

type Section = 'friends' | 'messages' | 'groups' | 'share' | 'privacy';

/**
 * Community tab, wired to /api/v1/community/*. Every list/action handles
 * not-configured (404/503), needs-auth, offline and empty states honestly;
 * no seed people/messages are presented as real.
 */
export default function CommunityScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const t = (key: TranslationKey) => translate(locale, key);
  const authStatus = useAuthStore((s) => s.status);
  const myId = useAuthStore((s) => s.user?.id);
  const online = useIsOnline();

  const [section, setSection] = useState<Section>('friends');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reasonText = useCallback((reason: UnavailableReason): string =>
    reason === 'notConfigured' ? translate(locale, 'p4.notConfigured')
    : reason === 'needsAuth' ? translate(locale, 'p4.needsAuth')
    : reason === 'offline' ? translate(locale, 'p4.offline')
    : translate(locale, 'p4.failed'), [locale]);

  const act = useCallback(async (
    key: string,
    fn: () => Promise<ApiResult<unknown>>,
    success?: string,
    onOk?: () => void | Promise<void>,
  ) => {
    setBusy(key); setNotice(null);
    const result = await fn();
    setBusy(null);
    if (result.status === 'unavailable') { setNotice(reasonText(result.reason)); return false; }
    if (success) setNotice(success);
    await onOk?.();
    return true;
  }, [reasonText]);

  // Friends
  const [friends, setFriends] = useState<ApiResult<CommunityUser[]> | null>(null);
  const [requests, setRequests] = useState<ApiResult<FriendRequest[]> | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ApiResult<CommunityUser[]> | null>(null);
  const loadFriends = useCallback(async () => {
    const [f, r] = await Promise.all([communityApi.friends(), communityApi.requests()]);
    setFriends(f); setRequests(r);
  }, []);
  useEffect(() => { if (section === 'friends') void loadFriends(); }, [section, loadFriends]);

  // Messages
  const [threads, setThreads] = useState<ApiResult<Conversation[]> | null>(null);
  const [openThread, setOpenThread] = useState<Conversation | null>(null);
  const [threadMessages, setThreadMessages] = useState<ApiResult<Message[]> | null>(null);
  const [draft, setDraft] = useState('');
  const loadThreads = useCallback(async () => setThreads(await communityApi.conversations()), []);
  useEffect(() => { if (section === 'messages' && !openThread) void loadThreads(); }, [section, openThread, loadThreads]);
  const openConversation = useCallback(async (conv: Conversation) => {
    setOpenThread(conv); setThreadMessages(null);
    setThreadMessages(await communityApi.messages(conv.id, myId));
  }, [myId]);
  const messageUser = useCallback((user: CommunityUser) =>
    act(`dm-${user.id}`, async () => {
      const started = await communityApi.startConversation(user.id);
      if (started.status === 'ok' && started.data) {
        setSection('messages');
        await openConversation(started.data);
      }
      return started;
    }), [act, openConversation]);

  // Groups
  const [groups, setGroups] = useState<ApiResult<Group[]> | null>(null);
  const [openGroup, setOpenGroup] = useState<Group | null>(null);
  const [groupMessages, setGroupMessages] = useState<ApiResult<Message[]> | null>(null);
  const [groupChallenges, setGroupChallenges] = useState<ApiResult<GroupChallenge[]> | null>(null);
  const [groupBoard, setGroupBoard] = useState<ApiResult<LeaderboardEntry[]> | null>(null);
  const [groupDraft, setGroupDraft] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupTopic, setNewGroupTopic] = useState('');
  const [newGroupLevel, setNewGroupLevel] = useState('A1');
  const [newGroupVisibility, setNewGroupVisibility] = useState<Visibility>('public');
  const loadGroups = useCallback(async () => setGroups(await communityApi.groups()), []);
  useEffect(() => { if (section === 'groups' && !openGroup) void loadGroups(); }, [section, openGroup, loadGroups]);
  const openGroupDetail = useCallback(async (group: Group) => {
    setOpenGroup(group);
    setGroupMessages(null); setGroupChallenges(null); setGroupBoard(null);
    const [m, c, b] = await Promise.all([
      communityApi.groupMessages(group.id, myId),
      communityApi.groupChallenges(group.id),
      communityApi.groupLeaderboard(group.id),
    ]);
    setGroupMessages(m); setGroupChallenges(c); setGroupBoard(b);
  }, [myId]);

  // Share
  const [shared, setShared] = useState<ApiResult<SharedContent[]> | null>(null);
  const [shareTitle, setShareTitle] = useState('');
  const [shareBody, setShareBody] = useState('');
  const [shareType, setShareType] = useState('note');
  const [shareVisibility, setShareVisibility] = useState<Visibility>('friends');
  const loadShared = useCallback(async () => setShared(await communityApi.shared()), []);
  useEffect(() => { if (section === 'share') void loadShared(); }, [section, loadShared]);

  // Privacy + blocks
  const [privacy, setPrivacy] = useState<PrivacySettings>(DEFAULT_PRIVACY);
  const [privacyState, setPrivacyState] = useState<ApiResult<PrivacySettings> | null>(null);
  const [blocks, setBlocks] = useState<ApiResult<CommunityUser[]> | null>(null);
  const loadPrivacy = useCallback(async () => {
    const [p, b] = await Promise.all([communityApi.privacy(), communityApi.blocks()]);
    setPrivacyState(p);
    if (p.status === 'ok') setPrivacy(p.data);
    setBlocks(b);
  }, []);
  useEffect(() => { if (section === 'privacy') void loadPrivacy(); }, [section, loadPrivacy]);
  const patchPrivacy = useCallback(async (patch: Partial<PrivacySettings>) => {
    const previous = privacy;
    setPrivacy({ ...privacy, ...patch });
    const result = await communityApi.updatePrivacy(patch);
    if (result.status === 'unavailable') {
      setPrivacy(previous);
      setNotice(reasonText(result.reason));
    } else {
      setPrivacy(result.data);
      setNotice(translate(locale, 'community.privacySaved'));
    }
  }, [privacy, reasonText, locale]);

  // Report
  const [reportTarget, setReportTarget] = useState<{ type: string; id: string; label: string } | null>(null);
  const [reportReason, setReportReason] = useState('');

  const listState = <T,>(
    result: ApiResult<T[]> | null, emptyMessage: string,
    render: (items: T[]) => ReactNode, onRetry: () => void,
  ): ReactNode => {
    if (result === null) return <StateView state="skeleton" />;
    if (result.status === 'unavailable') {
      return <StateView state={result.reason === 'offline' ? 'offline' : 'error'}
        message={reasonText(result.reason)} onRetry={onRetry} />;
    }
    if (result.data.length === 0) return <StateView state="empty" message={emptyMessage} />;
    return <>{render(result.data)}</>;
  };

  const userActions = (user: CommunityUser, opts: { friend?: boolean; addable?: boolean }) => (
    <View style={styles.row}>
      {opts.addable ? (
        <Button label={t('community.addFriend')} loading={busy === `add-${user.id}`}
          onPress={() => { void act(`add-${user.id}`, () => communityApi.sendRequest(user.id), t('community.requestSent')); }} />
      ) : null}
      <Button label={t('community.message')} variant="secondary" loading={busy === `dm-${user.id}`}
        onPress={() => { void messageUser(user); }} />
      {opts.friend ? (
        <Button label={t('community.removeFriend')} variant="ghost" loading={busy === `rm-${user.id}`}
          onPress={() => { void act(`rm-${user.id}`, () => communityApi.removeFriend(user.id), undefined, loadFriends); }} />
      ) : null}
      <Button label={t('p4.report')} variant="ghost"
        onPress={() => setReportTarget({ type: 'user', id: user.id, label: user.displayName })} />
      <Button label={t('p4.block')} variant="ghost" loading={busy === `block-${user.id}`}
        onPress={() => { void act(`block-${user.id}`, () => communityApi.block(user.id), t('p4.blocked'), loadFriends); }} />
    </View>
  );

  const messageList = (result: ApiResult<Message[]> | null, onRetry: () => void) =>
    listState(result, t('community.noMessages'), (items) => items.map((m) => (
      <View key={m.id} style={[styles.bubbleRow, m.mine && styles.bubbleRowMine]}>
        <View style={[styles.bubble, {
          backgroundColor: m.mine ? theme.background : theme.surface, borderColor: theme.border,
        }]}>
          {!m.mine && m.senderName ? <Muted>{m.senderName}</Muted> : null}
          <Body>{m.body}</Body>
          <Button label={t('p4.report')} variant="ghost"
            onPress={() => setReportTarget({ type: 'message', id: m.id, label: m.body.slice(0, 40) })} />
        </View>
      </View>
    )), onRetry);

  if (authStatus === 'signedOut') {
    return (
      <Screen title={t('community.title')} subtitle={t('community.subtitle')}>
        <Card>
          <Body>{t('p4.needsAuth')}</Body>
          <Button label={t('common.signIn')} onPress={() => router.push('/auth/login')} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen title={t('community.title')} subtitle={t('community.subtitle')}>
      {online === false ? <StateView state="offline" /> : null}
      <ChipRow accessibilityLabel={t('community.title')} value={section}
        onChange={(next) => { setSection(next); setNotice(null); }}
        options={[
          { id: 'friends', label: t('community.friends') },
          { id: 'messages', label: t('community.messages') },
          { id: 'groups', label: t('community.groups') },
          { id: 'share', label: t('community.share') },
          { id: 'privacy', label: t('community.privacy') },
        ]} />
      {notice ? <Card><Body>{notice}</Body></Card> : null}

      {reportTarget ? (
        <Card>
          <CardTitle>{`${t('p4.report')}: ${reportTarget.label}`}</CardTitle>
          <TextField label={t('p4.reportReason')} value={reportReason} onChangeText={setReportReason} />
          <View style={styles.row}>
            <Button label={t('p4.report')} loading={busy === 'report'} disabled={!reportReason.trim()}
              onPress={() => {
                void act('report',
                  () => communityApi.report({ targetType: reportTarget.type, targetId: reportTarget.id, reason: reportReason.trim() }),
                  t('p4.reportSent'),
                  () => { setReportTarget(null); setReportReason(''); });
              }} />
            <Button label={t('p4.cancel')} variant="ghost" onPress={() => setReportTarget(null)} />
          </View>
        </Card>
      ) : null}

      {section === 'friends' && (
        <>
          <SectionTitle>{t('community.requests')}</SectionTitle>
          {listState(requests, t('community.noRequests'), (items) => items.map((req) => (
            <Card key={req.id}>
              <CardTitle>{req.from.displayName}</CardTitle>
              {req.from.level ? <Muted>{`${t('common.level')} ${req.from.level}`}</Muted> : null}
              <View style={styles.row}>
                <Button label={t('community.accept')} loading={busy === `req-${req.id}`}
                  onPress={() => { void act(`req-${req.id}`, () => communityApi.respondRequest(req.id, true), undefined, loadFriends); }} />
                <Button label={t('community.decline')} variant="secondary"
                  onPress={() => { void act(`req-${req.id}`, () => communityApi.respondRequest(req.id, false), undefined, loadFriends); }} />
              </View>
            </Card>
          )), () => { void loadFriends(); })}

          <SectionTitle>{t('community.friends')}</SectionTitle>
          {listState(friends, t('community.noFriends'), (items) => items.map((user) => (
            <Card key={user.id}>
              <CardTitle>{user.displayName}</CardTitle>
              <Muted>{[user.level ? `${t('common.level')} ${user.level}` : null,
                user.xp !== undefined ? format(t('community.xp'), { xp: user.xp }) : null]
                .filter(Boolean).join(' · ') || '—'}</Muted>
              {userActions(user, { friend: true })}
            </Card>
          )), () => { void loadFriends(); })}

          <SectionTitle>{t('community.searchUsers')}</SectionTitle>
          <TextField label={t('community.searchUsers')} value={searchQuery} onChangeText={setSearchQuery}
            placeholder={t('community.searchPlaceholder')} autoCapitalize="none" />
          <Button label={t('community.search')} loading={busy === 'search'} disabled={!searchQuery.trim()}
            onPress={() => {
              setBusy('search');
              void communityApi.searchUsers(searchQuery.trim())
                .then((r) => { setSearchResults(r); setBusy(null); });
            }} />
          {searchResults !== null && listState(searchResults, t('community.noUsers'),
            (items) => items.map((user) => (
              <Card key={user.id}>
                <CardTitle>{user.displayName}</CardTitle>
                {user.level ? <Muted>{`${t('common.level')} ${user.level}`}</Muted> : null}
                {userActions(user, { addable: true })}
              </Card>
            )), () => setSearchResults(null))}
        </>
      )}

      {section === 'messages' && (
        openThread ? (
          <>
            <Button label={t('p4.back')} variant="ghost" onPress={() => setOpenThread(null)} />
            <SectionTitle>{openThread.title}</SectionTitle>
            {messageList(threadMessages, () => { void openConversation(openThread); })}
            <TextField label={t('community.message')} value={draft} onChangeText={setDraft}
              placeholder={t('community.messagePlaceholder')} multiline />
            <Button label={busy === 'send' ? t('p4.sending') : t('p4.send')}
              loading={busy === 'send'} disabled={!draft.trim() || online === false}
              onPress={() => {
                const body = draft.trim();
                void act('send', async () => {
                  const sent = await communityApi.sendMessage(openThread.id, body);
                  if (sent.status === 'ok') {
                    setDraft('');
                    setThreadMessages(await communityApi.messages(openThread.id, myId));
                  }
                  return sent;
                });
              }} />
          </>
        ) : listState(threads, t('community.noThreads'), (items) => items.map((conv) => (
          <Card key={conv.id} onPress={() => { void openConversation(conv); }} accessibilityLabel={conv.title}>
            <CardTitle>{conv.title}</CardTitle>
            {conv.lastMessage ? <Muted>{conv.lastMessage}</Muted> : null}
            {conv.unread ? <Muted>{`${conv.unread}`}</Muted> : null}
          </Card>
        )), () => { void loadThreads(); })
      )}

      {section === 'groups' && (
        openGroup ? (
          <>
            <Button label={t('p4.back')} variant="ghost" onPress={() => setOpenGroup(null)} />
            <SectionTitle>{openGroup.name}</SectionTitle>
            {openGroup.topic ? <Muted>{openGroup.topic}</Muted> : null}
            <View style={styles.row}>
              {openGroup.joined ? (
                <Button label={t('p4.leave')} variant="secondary" loading={busy === 'group-membership'}
                  onPress={() => {
                    void act('group-membership', () => communityApi.leaveGroup(openGroup.id), undefined,
                      async () => { setOpenGroup({ ...openGroup, joined: false }); await loadGroups(); });
                  }} />
              ) : (
                <Button label={t('p4.join')} loading={busy === 'group-membership'}
                  onPress={() => {
                    void act('group-membership', () => communityApi.joinGroup(openGroup.id), t('p4.joined'),
                      async () => { setOpenGroup({ ...openGroup, joined: true }); await loadGroups(); });
                  }} />
              )}
              <Button label={t('p4.report')} variant="ghost"
                onPress={() => setReportTarget({ type: 'group', id: openGroup.id, label: openGroup.name })} />
            </View>

            <SectionTitle>{t('community.challenges')}</SectionTitle>
            {listState(groupChallenges, t('community.noChallenges'), (items) => items.map((c) => (
              <Card key={c.id}>
                <CardTitle>{c.title}</CardTitle>
                {c.description ? <Muted>{c.description}</Muted> : null}
                {c.target ? <ProgressBar value={(c.progress ?? 0) / c.target} accessibilityLabel={c.title} /> : null}
                <Button label={c.joined ? t('community.entered') : t('community.enterChallenge')}
                  variant={c.joined ? 'secondary' : 'primary'} disabled={c.joined}
                  loading={busy === `challenge-${c.id}`}
                  onPress={() => {
                    void act(`challenge-${c.id}`,
                      () => communityApi.joinChallenge(openGroup.id, c.id), t('community.entered'),
                      async () => setGroupChallenges(await communityApi.groupChallenges(openGroup.id)));
                  }} />
              </Card>
            )), () => { void openGroupDetail(openGroup); })}

            <SectionTitle>{t('community.leaderboard')}</SectionTitle>
            {listState(groupBoard, t('community.noLeaderboard'), (items) => (
              <Card>
                {items.map((entry) => (
                  <View key={entry.userId} style={styles.boardRow}>
                    <Text style={{ color: theme.textMuted, minWidth: 32 }}>{entry.rank ?? '—'}</Text>
                    <Text style={[styles.flex, { color: theme.text, textAlign: 'auto' }]}>{entry.displayName}</Text>
                    <Muted>{format(t('community.xp'), { xp: entry.xp })}</Muted>
                  </View>
                ))}
              </Card>
            ), () => { void openGroupDetail(openGroup); })}

            <SectionTitle>{t('community.groupChat')}</SectionTitle>
            {messageList(groupMessages, () => { void openGroupDetail(openGroup); })}
            <TextField label={t('community.groupChat')} value={groupDraft} onChangeText={setGroupDraft}
              placeholder={t('community.messagePlaceholder')} multiline />
            <Button label={busy === 'group-send' ? t('p4.sending') : t('p4.send')}
              loading={busy === 'group-send'} disabled={!groupDraft.trim() || online === false}
              onPress={() => {
                const body = groupDraft.trim();
                void act('group-send', async () => {
                  const sent = await communityApi.sendGroupMessage(openGroup.id, body);
                  if (sent.status === 'ok') {
                    setGroupDraft('');
                    setGroupMessages(await communityApi.groupMessages(openGroup.id, myId));
                  }
                  return sent;
                });
              }} />
          </>
        ) : (
          <>
            {listState(groups, t('community.noGroups'), (items) => items.map((group) => (
              <Card key={group.id}>
                <CardTitle>{group.name}</CardTitle>
                <Muted>{[group.level, group.topic,
                  group.memberCount !== undefined
                    ? format(t('p4.members'), { count: group.memberCount }) : null]
                  .filter(Boolean).join(' · ')}</Muted>
                <View style={styles.row}>
                  <Button label={t('p4.open')} variant="secondary"
                    onPress={() => { void openGroupDetail(group); }} />
                  {group.joined ? (
                    <Button label={t('p4.leave')} variant="ghost" loading={busy === `join-${group.id}`}
                      onPress={() => { void act(`join-${group.id}`, () => communityApi.leaveGroup(group.id), undefined, loadGroups); }} />
                  ) : (
                    <Button label={t('p4.join')} loading={busy === `join-${group.id}`}
                      onPress={() => { void act(`join-${group.id}`, () => communityApi.joinGroup(group.id), t('p4.joined'), loadGroups); }} />
                  )}
                </View>
              </Card>
            )), () => { void loadGroups(); })}

            <SectionTitle>{t('community.createGroup')}</SectionTitle>
            <Card>
              <TextField label={t('community.groupName')} value={newGroupName} onChangeText={setNewGroupName} />
              <TextField label={t('community.groupTopic')} value={newGroupTopic} onChangeText={setNewGroupTopic} />
              <Muted>{t('exams.level')}</Muted>
              <ChipRow value={newGroupLevel} onChange={setNewGroupLevel}
                options={['A1', 'A2', 'B1', 'B2'].map((l) => ({ id: l, label: l }))} />
              <Muted>{t('p4.visibility')}</Muted>
              <ChipRow value={newGroupVisibility} onChange={setNewGroupVisibility} options={[
                { id: 'public' as Visibility, label: t('p4.visibility.public') },
                { id: 'friends' as Visibility, label: t('p4.visibility.friends') },
                { id: 'private' as Visibility, label: t('p4.visibility.private') },
              ]} />
              <Button label={t('community.createGroup')} loading={busy === 'create-group'}
                disabled={!newGroupName.trim()}
                onPress={() => {
                  void act('create-group',
                    () => communityApi.createGroup({
                      name: newGroupName.trim(), topic: newGroupTopic.trim(),
                      level: newGroupLevel, visibility: newGroupVisibility,
                    }),
                    t('community.groupCreated'),
                    async () => { setNewGroupName(''); setNewGroupTopic(''); await loadGroups(); });
                }} />
            </Card>
          </>
        )
      )}

      {section === 'share' && (
        <>
          <SectionTitle>{t('community.shareTitle')}</SectionTitle>
          <Card>
            <TextField label={t('community.shareTitle')} value={shareTitle} onChangeText={setShareTitle}
              placeholder={t('community.sharePlaceholderTitle')} />
            <TextField label={t('community.share')} value={shareBody} onChangeText={setShareBody}
              placeholder={t('community.sharePlaceholderBody')} multiline />
            <Muted>{t('community.contentType')}</Muted>
            <ChipRow value={shareType} onChange={setShareType} options={[
              { id: 'note', label: t('community.type.note') },
              { id: 'vocabulary', label: t('community.type.vocabulary') },
              { id: 'lesson', label: t('community.type.lesson') },
              { id: 'achievement', label: t('community.type.achievement') },
            ]} />
            <Muted>{t('p4.visibility')}</Muted>
            <ChipRow value={shareVisibility} onChange={setShareVisibility} options={[
              { id: 'public' as Visibility, label: t('p4.visibility.public') },
              { id: 'friends' as Visibility, label: t('p4.visibility.friends') },
              { id: 'group' as Visibility, label: t('p4.visibility.group') },
              { id: 'private' as Visibility, label: t('p4.visibility.private') },
            ]} />
            <Button label={t('community.shareButton')} loading={busy === 'share'}
              disabled={!shareTitle.trim()}
              onPress={() => {
                void act('share',
                  () => communityApi.share({
                    title: shareTitle.trim(), body: shareBody.trim(),
                    contentType: shareType, visibility: shareVisibility,
                  }),
                  t('community.sharedOk'),
                  async () => { setShareTitle(''); setShareBody(''); await loadShared(); });
              }} />
          </Card>
          {listState(shared, t('community.noShared'), (items) => items.map((item) => (
            <Card key={item.id}>
              <CardTitle>{item.title}</CardTitle>
              {item.body ? <Body>{item.body}</Body> : null}
              <Muted>{[item.authorName, item.contentType,
                t(`p4.visibility.${item.visibility}` as TranslationKey)].filter(Boolean).join(' · ')}</Muted>
              <Button label={t('p4.report')} variant="ghost"
                onPress={() => setReportTarget({ type: 'shared', id: item.id, label: item.title })} />
            </Card>
          )), () => { void loadShared(); })}
        </>
      )}

      {section === 'privacy' && (
        <>
          <SectionTitle>{t('community.privacyTitle')}</SectionTitle>
          <Muted>{t('community.privacyNote')}</Muted>
          {privacyState?.status === 'unavailable' ? (
            <StateView state={privacyState.reason === 'offline' ? 'offline' : 'error'}
              message={reasonText(privacyState.reason)} onRetry={() => { void loadPrivacy(); }} />
          ) : (
            <Card>
              <Muted>{t('community.profileVisibility')}</Muted>
              <ChipRow value={privacy.profileVisibility}
                onChange={(v) => { void patchPrivacy({ profileVisibility: v }); }}
                options={[
                  { id: 'public' as Visibility, label: t('p4.visibility.public') },
                  { id: 'friends' as Visibility, label: t('p4.visibility.friends') },
                  { id: 'private' as Visibility, label: t('p4.visibility.private') },
                ]} />
              <ToggleRow label={t('community.showOnLeaderboard')}
                description={t('community.showOnLeaderboardDesc')}
                value={privacy.showOnLeaderboard}
                onChange={(v) => { void patchPrivacy({ showOnLeaderboard: v }); }} />
              <ToggleRow label={t('community.allowFriendRequests')}
                value={privacy.allowFriendRequests}
                onChange={(v) => { void patchPrivacy({ allowFriendRequests: v }); }} />
              <ToggleRow label={t('community.allowMessages')}
                value={privacy.allowMessages}
                onChange={(v) => { void patchPrivacy({ allowMessages: v }); }} />
            </Card>
          )}
          <SectionTitle>{t('community.blockedUsers')}</SectionTitle>
          {listState(blocks, t('community.noBlocked'), (items) => items.map((user) => (
            <Card key={user.id}>
              <CardTitle>{user.displayName}</CardTitle>
              <Button label={t('p4.unblock')} variant="secondary" loading={busy === `unblock-${user.id}`}
                onPress={() => { void act(`unblock-${user.id}`, () => communityApi.unblock(user.id), t('p4.unblocked'), loadPrivacy); }} />
            </Card>
          )), () => { void loadPrivacy(); })}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  boardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  flex: { flex: 1 },
  bubbleRow: { flexDirection: 'row' },
  bubbleRowMine: { flexDirection: 'row-reverse' },
  bubble: {
    borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs,
    maxWidth: '88%', minHeight: 44,
  },
});
