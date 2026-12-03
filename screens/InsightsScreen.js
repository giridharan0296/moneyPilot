// ----------------------------------------------------------------------------
// InsightsScreen — the main AI-insights view (inside the Analysis tab).
//
// States handled:
//
//   1. Not configured   → CTA card pointing to Settings → AI Insights
//   2. Configured, no insights yet → "Generate insights" button + tips
//   3. Loading                    → button shows Analyzing
//   4. Error                       → red banner with retry
//   5. Have insights               → month brief, InsightCard rows, refresh
//
// Deep-link routing:
//   Each insight's action carries a `route` name that maps cleanly to
//   one of our nested-stack screens. The action handler dispatches via
//   the top-level navigation prop, using the parent-tab pattern for
//   cross-stack targets (e.g. jumping into ToolsStack from AnalysisStack).
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import {
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppButton           from '../components/AppButton';
import AppIcon             from '../components/AppIcon';
import InsightCard         from '../components/InsightCard';
import PreviewSummaryModal from '../components/PreviewSummaryModal';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { EmptyState as VisualEmptyState } from '../components/UiPrimitives';
import { useAiInsights } from '../contexts/AiInsightsContext';
import { buildMonthBrief } from '../lib/insightBrief';
import { openTransactionsTab, goToTab } from '../lib/navigationTabReset';

// Which bottom-tab hosts each deep-link route. Kept here (not spread
// across insights) so a future refactor of tabs → stacks only touches
// this table.
//
// v4 restructure: Analysis + Tools + Settings tabs collapsed into a
// single "More" hub, so every non-Invest target now routes via 'More'
// rather than its old dedicated tab. Route names inside the More stack
// were preserved so this table is a one-line swap per entry.
const ROUTE_TO_TAB = {
  Plans:                  'Insights',
  PlanChooser:            'Insights',
  Budgets:                'Insights',
  Loans:                  'More',
  Goals:                  'Insights',
  ActivityTimeline:       'More',
  InsurancePolicies:      'More',
  RecurringTransactions:  'More',
  Transfers:              'More',
  Portfolio:              'Invest',
  NetWorth:               'Invest',
  Reports:                'More',
  CashFlow:               'More',
  Search:                 'More',
  FundamentalAnalysis:    'More',
};

function shortDay(date) {
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function relativeAge(iso) {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000)       return 'just now';
  const mins = Math.round(ms / 60_000);
  if (mins < 60)         return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24)          return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  if (days === 1)        return 'yesterday';
  if (days < 30)         return `${days} days ago`;
  return new Date(iso).toLocaleDateString();
}

export default function InsightsScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    ready, insights, generatedAt, provider, model,
    loading, error, generate, configured,
    summary, summaryJson, confirmBeforeSend, showSampleInsights, isSample,
  } = useAiInsights();

  // Modal state. Two independent flows use the same modal component:
  //   - previewMode='inspect'  → user tapped "Preview the summary" (Close only)
  //   - previewMode='confirm'  → user tapped "Generate" WITH
  //                              confirmBeforeSend=true (Cancel/Send)
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState('inspect');

  // Central "Generate" handler — respects the confirm-before-send
  // preference. When ON, opens the modal in confirm mode; when OFF,
  // dispatches immediately (the modal is still reachable via the
  // "Preview the summary" link if the user wants to inspect after the fact).
  const handleGenerate = () => {
    if (confirmBeforeSend) {
      setPreviewMode('confirm');
      setPreviewOpen(true);
    } else {
      generate();
    }
  };

  const handleConfirmSend = () => {
    setPreviewOpen(false);
    generate();
  };

  const openInspectPreview = () => {
    setPreviewMode('inspect');
    setPreviewOpen(true);
  };

  // Deep-link dispatcher. Cross-stack targets go via the parent tab
  // (React Navigation resolves `screen` inside the tab's stack).
  const handleAction = (action) => {
    if (!action?.route) return;
    if (action.route === 'Transfers') {
      openTransactionsTab(navigation, { initialTab: 'transfer' });
      return;
    }
    if (action.route === 'Loans') {
      openTransactionsTab(navigation, { initialTab: 'loan' });
      return;
    }
    // Budgets / Goals are tabs of the single Plans screen. Routing to the
    // legacy names would push a second Plans screen onto the stack, so open
    // (or re-focus) Plans with the matching tab instead.
    if (action.route === 'Budgets' || action.route === 'Goals') {
      navigation.navigate('Plans', { tab: action.route === 'Budgets' ? 'budgets' : 'goals' });
      return;
    }
    const tab = ROUTE_TO_TAB[action.route];
    if (!tab) return;
    // Net worth is the Wealth tab's home; every other route is a page.
    if (action.route === 'NetWorth') goToTab(navigation, 'Invest');
    else navigation.navigate(action.route);
  };

  // Severity counts beside the section label. We don't SORT insights by
  // severity because the LLM already puts the most impactful first; the
  // counts are just a scanning aid.
  const counts = useMemo(() => {
    const c = { critical: 0, warn: 0, info: 0, good: 0 };
    (insights ?? []).forEach((i) => { c[i.severity] = (c[i.severity] ?? 0) + 1; });
    return c;
  }, [insights]);

  const brief = useMemo(() => buildMonthBrief(summary), [summary]);

  // ---- Empty / not-configured states ----------------------------------

  if (!ready) return null; // brief flicker guard on cold-start

  if (!configured && !isSample) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
        <View style={styles.padCard}>
          <View style={[styles.tile, { backgroundColor: themeColors.accent.investmentSoft }]}>
            <AppIcon name="sparkles" size={20} color={themeColors.accent.investment} strokeWidth={2} />
          </View>
          <Text style={styles.ctaTitle}>AI review is off</Text>
          <Text style={styles.small}>
            Turn it on in Settings to let a large-language model review your
            spending, investments, budgets and goals, and surface the changes
            worth acting on.
          </Text>
          <Text style={styles.small}>
            An aggregate summary of your finances is sent to your chosen
            provider (OpenAI / Groq / OpenRouter / DeepSeek / Cursor / custom).
            Individual transactions are never sent.
          </Text>
          <AppButton
            label="Open Settings"
            // Settings lives inside the More tab in v4 — nested navigate
            // keeps the More tab focused and drills straight to the AI area
            // so the back button returns to MoreMenu.
            onPress={() => navigation.navigate('SettingsAI')}
          />
          <AppButton label="View sample insights" variant="secondary" onPress={showSampleInsights} />
        </View>
      </ScrollView>
    );
  }

  // ---- Main view -------------------------------------------------------

  const hasInsights = insights && insights.length > 0;
  // A "you are doing well" row does not belong under "Worth acting on".
  const toAct = (insights ?? []).filter((i) => i.severity !== 'good');
  const goingWell = (insights ?? []).filter((i) => i.severity === 'good');
  const severitySummary = [
    counts.critical ? `${counts.critical} critical` : '',
    counts.warn ? `${counts.warn} to watch` : '',
    counts.info ? `${counts.info} to note` : '',
  ].filter(Boolean).join(' · ');
  const buttonLabel = loading
    ? 'Analyzing…'
    : isSample ? 'Set up AI' : hasInsights ? 'Refresh insights' : 'Generate insights';

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {isSample && (
        <View style={styles.sampleBanner}>
          <AppIcon name="info" size={16} color={themeColors.accent.investment} strokeWidth={2.2} />
          <Text style={styles.sampleBannerText}>
            These are example insights only. No financial data was analyzed or sent anywhere.
          </Text>
        </View>
      )}

      {!isSample && brief ? (
        <View style={styles.padCard}>
          <View style={styles.spread}>
            <Text style={styles.sectionLabel}>Your month in brief</Text>
            <View style={styles.datePill}>
              <Text style={styles.datePillText}>{shortDay(new Date())}</Text>
            </View>
          </View>
          <Text style={styles.briefText}>{brief}</Text>
        </View>
      ) : null}

      {/* Error banner */}
      {error && (
        <View style={styles.errorCard}>
          <AppIcon name="alert-triangle" size={16} color={themeColors.accent.expense} strokeWidth={2.2} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {toAct.length > 0 && (
        <View>
          <View style={[styles.spread, styles.sectionHead]}>
            <Text style={styles.sectionLabel}>Worth acting on</Text>
            {severitySummary ? <Text style={styles.sectionCount}>{severitySummary}</Text> : null}
          </View>
          <View style={styles.card}>
            {toAct.map((insight, i) => (
              <InsightCard key={insight.id} insight={insight} onAction={handleAction} first={i === 0} />
            ))}
          </View>
        </View>
      )}

      {goingWell.length > 0 && (
        <View>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionLabel}>Going well</Text>
          </View>
          <View style={styles.card}>
            {goingWell.map((insight, i) => (
              <InsightCard key={insight.id} insight={insight} onAction={handleAction} first={i === 0} />
            ))}
          </View>
        </View>
      )}

      {!hasInsights && !loading ? (
        <VisualEmptyState
          icon="sparkles"
          title="No insights yet"
          body="Your AI coach reviews the last two months: what changed, what to watch, what to keep doing."
          hint="Tap Generate insights below to create your first review."
        />
      ) : null}

      {!isSample && (
        <View style={styles.padCard}>
          <View style={styles.inline}>
            <AppIcon name="shield" size={20} color={themeColors.text.muted} strokeWidth={2} />
            <Text style={styles.name}>What is sent</Text>
          </View>
          <Text style={styles.small}>
            A summary of totals only, never individual transactions. You can review it before it is sent.
          </Text>
          {/* Inspect the exact payload at any time, independently of the
              confirmBeforeSend preference. */}
          <TouchableOpacity
            onPress={openInspectPreview}
            hitSlop={8}
            style={styles.linkHit}
            accessibilityRole="button"
            accessibilityLabel="Preview the summary that will be sent to AI"
          >
            <Text style={styles.link}>Preview the summary</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.spacer} />

      {generatedAt ? (
        <Text style={styles.meta}>
          Updated {relativeAge(generatedAt)}
          {isSample ? ', local examples' : model ? `, ${provider}/${model}` : ''}
        </Text>
      ) : null}

      <AppButton
        label={buttonLabel}
        disabled={loading}
        onPress={isSample
          ? () => navigation.navigate('SettingsAI')
          : handleGenerate}
      />

      <Text style={styles.footer}>
        {isSample
          ? 'Sample insights are illustrative only and are not based on your finances.'
          : 'Insights are AI-generated from a summary of your finances. Always double-check numbers before acting.'}
      </Text>

      {/* Preview / confirm-before-send modal.
          Rendered inside ScrollView so it inherits screen context, but
          it's a full Modal so absolute positioning isn't a concern. */}
      <PreviewSummaryModal
        visible={previewOpen}
        onClose={() => setPreviewOpen(false)}
        onConfirm={previewMode === 'confirm' ? handleConfirmSend : null}
        summary={summary}
        summaryJson={summaryJson}
        provider={provider}
        model={model}
      />
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { flexGrow: 1, padding: 16, paddingBottom: 32, gap: 16 },
  spacer:    { flex: 1 },

  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  padCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    padding: 16,
    gap: 10,
  },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHead: { marginBottom: 8 },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
  },
  sectionCount: { fontSize: 12.5, color: c.text.secondary },
  name:  { fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  link:  { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  linkHit: { alignSelf: 'flex-start' },

  ctaTitle: { fontSize: 18, fontWeight: '800', color: c.text.primary },

  briefText: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: c.text.primary },
  datePill: {
    borderRadius: 999,
    paddingVertical: 3,
    paddingHorizontal: 9,
    backgroundColor: c.accent.investmentSoft,
  },
  datePillText: { fontSize: 11.5, fontWeight: '700', color: c.accent.investment },

  sampleBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: c.accent.investmentSoft,
  },
  sampleBannerText: { flex: 1, color: c.accent.investment, fontSize: 12.5, lineHeight: 17 },

  errorCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: c.state.errorSurface,
  },
  errorText: { flex: 1, color: c.accent.expense, fontSize: 13, lineHeight: 18 },

  meta: { textAlign: 'center', color: c.text.muted, fontSize: 12.5 },
  footer: { textAlign: 'center', color: c.text.muted, fontSize: 11.5, lineHeight: 16 },
});
