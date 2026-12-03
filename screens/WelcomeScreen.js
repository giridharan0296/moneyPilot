import { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { APP_DISPLAY_NAME } from '../constants';

const COVER_POINTS = [
  { icon: 'receipt', title: 'Track your spending', body: 'Type it, say it, or import a statement.', bg: (c) => c.state.errorSurface, fg: (c) => c.accent.expense },
  { icon: 'gem', title: 'Know your net worth', body: 'What you own minus what you owe.', bg: (c) => c.accent.goldSoft, fg: (c) => c.accent.gold },
  { icon: 'target', title: 'Set up your goals', body: 'Budgets and goals you can keep to.', bg: (c) => c.state.successSurface, fg: (c) => c.accent.income },
  { icon: 'shield', title: 'Private and backed up', body: 'Your data stays yours.', bg: (c) => c.accent.primarySoft, fg: (c) => c.accent.primary },
];

// The figures below only illustrate what each screen of the app looks like;
// nothing in the intro reads or stands in for the person's own data.
function AccountsArt({ styles, colors }) {
  const rows = [
    { icon: 'banknote', label: 'Cash', amount: '₹6,300', bg: colors.state.successSurface, fg: colors.accent.income },
    { icon: 'landmark', label: 'Accounts', amount: '₹2,34,300', bg: colors.state.infoSurface, fg: colors.accent.transfer },
    { icon: 'trending-up', label: 'Investments', amount: '₹6,84,200', bg: colors.accent.investmentSoft, fg: colors.accent.investment },
  ];
  return (
    <View style={styles.artStack}>
      {rows.map((row) => (
        <View key={row.label} style={[styles.card, styles.artRow]}>
          <View style={[styles.tile, { backgroundColor: row.bg }]}>
            <AppIcon name={row.icon} size={20} color={row.fg} strokeWidth={2} />
          </View>
          <Text style={[styles.name, styles.flex]}>{row.label}</Text>
          <Text style={styles.amount}>{row.amount}</Text>
        </View>
      ))}
    </View>
  );
}

function SpendingArt({ styles, colors }) {
  const parts = [
    { flex: 37, color: colors.accent.primary, label: 'Home and rent', value: '37%' },
    { flex: 23, color: colors.accent.orange, label: 'Food', value: '23%' },
    { flex: 14, color: colors.accent.transfer, label: 'Transport', value: '14%' },
  ];
  return (
    <View style={[styles.card, styles.padCard]}>
      <Text style={styles.sectionLabel}>Where it went</Text>
      <View style={styles.stackBar}>
        {parts.map((p) => <View key={p.label} style={{ flex: p.flex, backgroundColor: p.color }} />)}
        <View style={{ flex: 12, backgroundColor: colors.accent.investment }} />
        <View style={{ flex: 14, backgroundColor: colors.accent.gold }} />
      </View>
      {parts.map((p) => (
        <View key={p.label} style={styles.between}>
          <View style={styles.legend}>
            <View style={[styles.legendDot, { backgroundColor: p.color }]} />
            <Text style={styles.nameSmall}>{p.label}</Text>
          </View>
          <Text style={styles.small}>{p.value}</Text>
        </View>
      ))}
    </View>
  );
}

function NetWorthArt({ styles, colors }) {
  return (
    <View style={styles.goldHero}>
      <Text style={styles.goldLabel}>NET WORTH</Text>
      <Text style={styles.goldValue}>₹42,70,900</Text>
      <Svg width="100%" height={60} viewBox="0 0 270 60" preserveAspectRatio="none">
        <Path
          d="M0 50 L38 46 L76 47 L114 36 L152 32 L190 24 L228 18 L270 6"
          fill="none"
          stroke={colors.bg.heroGoldText}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
      <View style={styles.splitBar}>
        <View style={{ flex: 79, backgroundColor: colors.text.onHeroPositive }} />
        <View style={{ flex: 21, backgroundColor: colors.text.onHeroNegative }} />
      </View>
      <View style={styles.between}>
        <Text style={styles.goldCaption}>Assets</Text>
        <Text style={styles.goldCaption}>Liabilities</Text>
      </View>
    </View>
  );
}

function GoalsArt({ styles, colors }) {
  const circumference = 163.36;
  return (
    <View style={styles.artStack}>
      <View style={[styles.card, styles.padCard, styles.goalRow]}>
        <Svg width={64} height={64} viewBox="0 0 64 64">
          <Circle cx={32} cy={32} r={26} fill="none" stroke={colors.bg.surfaceAlt} strokeWidth={8} />
          <Circle
            cx={32}
            cy={32}
            r={26}
            fill="none"
            stroke={colors.accent.income}
            strokeWidth={8}
            strokeLinecap="round"
            strokeDasharray={`${circumference * 0.8} ${circumference}`}
            transform="rotate(-90 32 32)"
          />
          <SvgText x={32} y={37} textAnchor="middle" fontSize={15} fontWeight="800" fill={colors.text.primary}>80%</SvgText>
        </Svg>
        <View style={styles.flex}>
          <Text style={styles.name}>Emergency fund</Text>
          <Text style={styles.small}>₹1,20,000 of ₹1,50,000</Text>
        </View>
      </View>
      <View style={[styles.card, styles.padCardTight]}>
        <View style={styles.between}>
          <Text style={styles.nameSmall}>Food budget</Text>
          <Text style={styles.small}>₹11,300 of ₹12,000</Text>
        </View>
        <View style={styles.budgetTrack}>
          <View style={[styles.budgetFill, { backgroundColor: colors.accent.expense }]} />
        </View>
      </View>
      <View style={[styles.card, styles.artRow]}>
        <View style={[styles.tile, { backgroundColor: colors.accent.investmentSoft }]}>
          <AppIcon name="sparkles" size={20} color={colors.accent.investment} strokeWidth={2} />
        </View>
        <Text style={[styles.nameSmall, styles.flex]}>AI tip for this month</Text>
      </View>
    </View>
  );
}

function BackupArt({ styles, colors }) {
  return (
    <View style={styles.backupArt}>
      <View style={styles.shieldBox}>
        <AppIcon name="shield" size={56} color={colors.accent.primary} strokeWidth={1.7} />
      </View>
      <View style={styles.tilesRow}>
        <View style={[styles.card, styles.miniTile]}>
          <AppIcon name="cloud" size={20} color={colors.accent.transfer} strokeWidth={2} />
          <Text style={styles.miniLabel}>Google Drive</Text>
        </View>
        <View style={[styles.card, styles.miniTile]}>
          <AppIcon name="bell" size={20} color={colors.state.warningSurfaceText} strokeWidth={2} />
          <Text style={styles.miniLabel}>Reminders</Text>
        </View>
      </View>
    </View>
  );
}

const SLIDES = [
  {
    key: 'all',
    Art: AccountsArt,
    tone: (c) => c.accent.primarySoft,
    title: 'Your finances in one place',
    body: 'Get the big picture on all your money. Track cash, accounts and investments, or import your data.',
  },
  {
    key: 'spend',
    Art: SpendingArt,
    tone: (c) => c.state.errorSurface,
    title: 'Track your spending',
    body: 'Log income and expenses in seconds, then see exactly where your money goes by category.',
  },
  {
    key: 'wealth',
    Art: NetWorthArt,
    tone: (c) => c.accent.goldSoft,
    title: 'Know your net worth',
    body: 'Assets minus liabilities, with your portfolio and allocation always up to date.',
  },
  {
    key: 'goals',
    Art: GoalsArt,
    tone: (c) => c.state.successSurface,
    title: 'Set up your goals',
    body: 'Plan budgets and goals for what matters to you, and get AI insights on what to do next.',
  },
  {
    key: 'backup',
    Art: BackupArt,
    tone: (c) => c.state.infoSurface,
    title: 'Private and backed up',
    body: 'Your data stays on your device. Back it up to Google Drive and set reminders so nothing slips.',
  },
];

/**
 * First-launch welcome: a carousel that opens on the cover page. Swipe through
 * or Skip at any point. Dismissal is persisted by the caller
 * (App.js) via STORAGE_KEYS.welcome_screen_seen so this never shows again.
 */
export default function WelcomeScreen({ onDismiss }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const scrollRef = useRef(null);
  const artHeight = Math.min(340, Math.round(height * 0.42));
  // The cover is page 0, ahead of the slides.
  const lastPage = page === SLIDES.length;

  const onScrollEnd = (e) => {
    setPage(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  // Hardware Back steps to the previous page before leaving the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 0) return false;
      scrollRef.current?.scrollTo({ x: (page - 1) * width, animated: true });
      setPage(page - 1);
      return true;
    });
    return () => sub.remove();
  }, [page, width]);

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: Math.max(28, insets.bottom + 12) }]}>
      <View style={styles.topBar}>
        {!lastPage && (
          <Pressable onPress={onDismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Skip introduction">
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        )}
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        style={styles.pager}
      >
        <View style={{ width }}>
          <ScrollView contentContainerStyle={styles.cover} showsVerticalScrollIndicator={false}>
            <Text style={styles.brand}>{APP_DISPLAY_NAME}</Text>
            <View>
              <Text style={styles.coverTitle}>Your finances in one place</Text>
              <Text style={styles.coverBody}>Spending, investments, loans and net worth, kept on your phone.</Text>
            </View>
            <View style={styles.coverPoints}>
              {COVER_POINTS.map((point) => (
                <View key={point.title} style={styles.coverPoint}>
                  <View style={[styles.tile, { backgroundColor: point.bg(colors) }]}>
                    <AppIcon name={point.icon} size={20} color={point.fg(colors)} strokeWidth={2} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.name}>{point.title}</Text>
                    <Text style={styles.small}>{point.body}</Text>
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
        {SLIDES.map(({ key, Art, tone, title, body }) => (
          <View key={key} style={[styles.slide, { width }]}>
            <View style={[styles.art, { height: artHeight, backgroundColor: tone(colors) }]}>
              <Art styles={styles} colors={colors} />
            </View>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.body}>{body}</Text>
          </View>
        ))}
      </ScrollView>

      <View style={styles.dots}>
        {['cover', ...SLIDES.map((slide) => slide.key)].map((key, i) => (
          <View key={key} style={[styles.dot, i === page && styles.dotActive]} />
        ))}
      </View>

      {lastPage && (
        <View style={styles.cta}>
          <AppButton label="Start now" onPress={onDismiss} />
        </View>
      )}
    </View>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  flex: { flex: 1, minWidth: 0 },

  cover: { flexGrow: 1, paddingHorizontal: 24, paddingBottom: 12, gap: 28 },
  brand: { fontSize: 26, fontWeight: '800', letterSpacing: -0.5, color: c.accent.primary },
  coverTitle: { fontSize: 40, lineHeight: 43, fontWeight: '800', letterSpacing: -1.2, color: c.text.primary },
  coverBody: { fontSize: 15, lineHeight: 20, color: c.text.secondary, marginTop: 12 },
  coverPoints: { gap: 18 },
  coverPoint: { flexDirection: 'row', alignItems: 'center', gap: 14 },

  topBar: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: 20 },
  skipText: { fontSize: 14.5, fontWeight: '700', color: c.accent.primary },
  pager: { flex: 1 },
  slide: { paddingHorizontal: 24 },
  art: { borderRadius: 32, padding: 24, justifyContent: 'center', overflow: 'hidden', marginBottom: 24 },
  title: { fontSize: 32, lineHeight: 35, fontWeight: '800', letterSpacing: -0.9, color: c.text.primary },
  body: { fontSize: 16, lineHeight: 23, color: c.text.secondary, marginTop: 12 },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, marginVertical: 16 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.border.subtle },
  dotActive: { width: 22, backgroundColor: c.accent.primary },
  cta: { paddingHorizontal: 24 },

  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  padCard: { padding: 16, gap: 12 },
  padCardTight: { padding: 16, gap: 8 },
  artStack: { gap: 10 },
  artRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  tile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  nameSmall: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  amount: { fontSize: 15, fontWeight: '700', color: c.text.primary },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  stackBar: { flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', gap: 2 },

  goldHero: { backgroundColor: c.bg.heroGold, borderRadius: 22, padding: 18, gap: 10 },
  goldLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.bg.heroGoldMuted },
  goldValue: { fontSize: 34, lineHeight: 36, fontWeight: '800', letterSpacing: -1, color: c.bg.heroGoldText },
  goldCaption: { fontSize: 12.5, color: c.bg.heroGoldMuted },
  splitBar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2 },

  goalRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  budgetTrack: { height: 8, borderRadius: 4, backgroundColor: c.bg.surfaceAlt, overflow: 'hidden' },
  budgetFill: { width: '94%', height: 8, borderRadius: 4 },

  backupArt: { alignItems: 'center', gap: 18 },
  shieldBox: { width: 112, height: 112, borderRadius: 36, backgroundColor: c.bg.surface, alignItems: 'center', justifyContent: 'center' },
  tilesRow: { flexDirection: 'row', gap: 10, alignSelf: 'stretch' },
  miniTile: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 },
  miniLabel: { flexShrink: 1, fontSize: 13.5, fontWeight: '600', color: c.text.primary },
});
