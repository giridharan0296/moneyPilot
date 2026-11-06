import { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import AppButton from '../components/AppButton';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { spacing } from '../lib/theme';

const BLOB = '#C4F1FB';
const GREEN = '#22CC84';
const ORANGE = '#FFA555';
const SLATE = '#5A667E';
const RED = '#EF4444';
const PURPLE = '#A860E0';
const GOLD = '#F2C230';

// Light-blue blob every illustration sits on (matches the reference design).
function Blob({ children }) {
  return (
    <Svg width={260} height={260} viewBox="0 0 260 260">
      <Circle cx={130} cy={130} r={115} fill={BLOB} />
      <Rect x={150} y={14} width={90} height={14} rx={7} fill={BLOB} />
      <Circle cx={248} cy={34} r={7} fill={BLOB} />
      <Rect x={14} y={196} width={70} height={14} rx={7} fill={BLOB} />
      <Circle cx={36} cy={226} r={7} fill={BLOB} />
      {children}
    </Svg>
  );
}

function AllInOne() {
  return (
    <Blob>
      <Rect x={60} y={70} width={60} height={40} rx={6} fill={SLATE} />
      <Circle cx={100} cy={98} r={6} fill={RED} />
      <Circle cx={108} cy={98} r={6} fill={GOLD} />
      <Rect x={140} y={70} width={60} height={40} rx={6} fill={GREEN} />
      <Circle cx={170} cy={90} r={11} fill="#7DF0BE" />
      <Rect x={60} y={130} width={60} height={56} rx={8} fill="#B8BEC6" />
      <Circle cx={90} cy={158} r={14} fill="#8A929C" />
      <Rect x={140} y={130} width={60} height={56} rx={14} fill={GOLD} />
      <Circle cx={170} cy={158} r={18} fill="#F0AC4A" />
    </Blob>
  );
}

function Spending() {
  const rows = [
    { y: 62, color: RED, w: 110 },
    { y: 112, color: ORANGE, w: 70 },
    { y: 162, color: PURPLE, w: 36 },
  ];
  return (
    <Blob>
      {rows.map((r) => (
        <G key={r.y}>
          <Rect x={50} y={r.y} width={160} height={42} rx={6} fill="#FFFFFF" />
          <Rect x={50} y={r.y + 38} width={r.w} height={4} rx={2} fill={r.color} />
          <Circle cx={72} cy={r.y + 19} r={8} fill={r.color} />
          <Rect x={150} y={r.y + 15} width={44} height={8} rx={4} fill={r.color} />
        </G>
      ))}
      <Circle cx={130} cy={198} r={20} fill={GREEN} />
      <Path d="M121 207 l2 -8 l12 -12 l6 6 l-12 12 z" fill="#FFFFFF" />
    </Blob>
  );
}

function Wealth() {
  return (
    <Blob>
      <Circle cx={130} cy={130} r={62} fill="none" stroke={SLATE} strokeWidth={26} />
      <Path d="M130 68 A62 62 0 0 1 190 146" fill="none" stroke={GREEN} strokeWidth={26} />
      <Path d="M190 146 A62 62 0 0 1 100 188" fill="none" stroke={ORANGE} strokeWidth={26} />
      <Rect x={113} y={138} width={34} height={8} rx={4} fill={GOLD} />
      <Rect x={113} y={124} width={34} height={8} rx={4} fill="#E6B020" />
      <Rect x={113} y={110} width={34} height={8} rx={4} fill={GOLD} />
    </Blob>
  );
}

function Goals() {
  return (
    <Blob>
      <Rect x={62} y={158} width={30} height={40} rx={5} fill={GREEN} />
      <Rect x={102} y={138} width={30} height={60} rx={5} fill={GREEN} />
      <Rect x={142} y={116} width={30} height={82} rx={5} fill={GREEN} />
      <Rect x={182} y={92} width={30} height={106} rx={5} fill={GREEN} />
      <Rect x={54} y={198} width={166} height={9} rx={4} fill={SLATE} />
      <Path d="M70 128 L140 76" stroke="#FFFFFF" strokeWidth={6} strokeLinecap="round" />
      <Rect x={196} y={46} width={4} height={48} fill="#6B7280" />
      <Path d="M200 46 h36 l-8 12 l8 12 h-36 z" fill={ORANGE} />
    </Blob>
  );
}

function Backup() {
  return (
    <Blob>
      <Path
        d="M92 160 a30 30 0 0 1 4 -60 a40 40 0 0 1 76 -6 a34 34 0 0 1 2 66 z"
        fill="#FFFFFF"
      />
      <Circle cx={130} cy={150} r={28} fill={GREEN} />
      <Path
        d="M130 136 v28 M118 152 l12 12 l12 -12"
        stroke="#FFFFFF"
        strokeWidth={6}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Blob>
  );
}

const SLIDES = [
  {
    key: 'all',
    Art: AllInOne,
    title: 'Your Finances in One Place',
    body: 'Get the big picture on all your money. Track cash, accounts and investments, or import your data.',
  },
  {
    key: 'spend',
    Art: Spending,
    title: 'Track your Spending',
    body: 'Log income and expenses in seconds, then see exactly where your money goes by category.',
  },
  {
    key: 'wealth',
    Art: Wealth,
    title: 'Know your Net Worth',
    body: 'Assets minus liabilities, with your portfolio and allocation always up to date.',
  },
  {
    key: 'goals',
    Art: Goals,
    title: 'Set up your Goals',
    body: 'Plan budgets and goals for what matters to you, and get AI insights on what to do next.',
  },
  {
    key: 'backup',
    Art: Backup,
    title: 'Private and Backed up',
    body: 'Your data stays on your device. Back it up to Google Drive and set reminders so nothing slips.',
  },
];

/**
 * First-launch intro carousel. Swipe through the slides (or tap "Start now"
 * at any point). Dismissal is persisted by the caller (App.js) via
 * STORAGE_KEYS.welcome_screen_seen so this never shows again.
 */
export default function WelcomeScreen({ onDismiss }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const scrollRef = useRef(null);

  const onScrollEnd = (e) => {
    setPage(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  // Hardware Back steps to the previous slide instead of leaving the app.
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
    <View style={styles.screen}>
      {page < SLIDES.length - 1 && (
        <Pressable
          onPress={onDismiss}
          hitSlop={12}
          style={styles.skip}
          accessibilityRole="button"
          accessibilityLabel="Skip introduction"
        >
          <Text style={styles.skipText}>Skip</Text>
        </Pressable>
      )}
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        style={styles.pager}
      >
        {SLIDES.map(({ key, Art, title, body }) => (
          <View key={key} style={[styles.slide, { width }]}>
            <View style={styles.art}>
              <Art />
            </View>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.body}>{body}</Text>
          </View>
        ))}
      </ScrollView>

      <View style={styles.dots}>
        {SLIDES.map((s, i) => (
          <View
            key={s.key}
            style={[
              styles.dot,
              i === page && { backgroundColor: themeColors.accent.primary, width: 14, height: 14, borderRadius: 7 },
            ]}
          />
        ))}
      </View>

      <View style={styles.cta}>
        <AppButton label="Start now" onPress={onDismiss} fullWidth={false} style={styles.ctaButton} />
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  screen: {
    flex: 1,
    backgroundColor: c.bg.canvas,
    paddingBottom: spacing['2xl'],
  },
  pager: { flex: 1 },
  skip: { position: 'absolute', top: spacing['2xl'], right: spacing.lg, zIndex: 1 },
  skipText: { color: c.text.muted, fontSize: 14, fontWeight: '700' },
  slide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  art: { marginBottom: spacing['2xl'] },
  title: {
    fontSize: 24,
    fontWeight: '600',
    color: c.text.primary,
    textAlign: 'center',
  },
  body: {
    fontSize: 16,
    lineHeight: 22,
    color: c.text.secondary,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
    marginVertical: spacing.lg,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: c.border.subtle,
  },
  cta: { alignItems: 'center' },
  ctaButton: { minWidth: 220, borderRadius: 999 },
});
