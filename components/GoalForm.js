import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker from './DatePicker';
import AppButton from './AppButton';
import AppIcon from './AppIcon';
import AmountCalculatorButton from './AmountCalculatorButton';
import QuickAddPickerItem from './QuickAddPickerItem';

import {
  GOAL_ICONS,
  KINDS,
  assetPickerTag,
  goalAddedTotal,
  goalCountMode,
  goalDateError,
  goalEntryError,
  migrateGoalAccountLinks,
  goalIconName,
} from '../lib/goals';
import { currencyMeta, formatMoneyDisplay } from '../lib/currency';
import { parseDepositAmount } from '../lib/goalDeposits';
import { useSettings } from '../contexts/SettingsContext';
import { radii, spacing, formInput } from '../lib/theme';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

// ----------------------------------------------------------------------------
// GoalForm — inline form for creating or editing a Goal.
//
// Field visibility depends on `kind`:
//   save       → how it counts money, then optional deadline
//                  added:  optional "Add money now" (new goals)
//                  linked: account / asset pickers + "also add money" switch
//   spend_cap  → linkedCategoryIds picker, startDate, deadline
//
// onSubmit gets the goal values plus `startEntry` ({ amount, accountId } or
// null): money to add right after a new goal is saved.
// ----------------------------------------------------------------------------

const KIND_TILES = {
  save: { title: 'Save up', detail: 'Put money toward it' },
  spend_cap: { title: 'Spend less', detail: 'Cap some categories' },
};

export default function GoalForm({
  initialValues = null,
  assets = [],
  allAssets = null,
  accounts = [],
  totalAssetCount = null,
  totalAccountCount = null,
  expenseCategories = [],
  // [{ account, free }] — accounts money can be set aside from (Add money now)
  sources = [],
  // account ids holding money set aside for any goal; they can't be linked whole
  setAsideAccountIds = null,
  submitLabel = 'Save goal',
  onSubmit,
  onCancel,
  lockKind = !!initialValues,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { baseCurrency } = useSettings();

  const [kind, setKind]       = useState(initialValues?.kind ?? 'save');
  const [name, setName]       = useState(initialValues?.name ?? '');
  const [emoji, setEmoji]     = useState(initialValues?.emoji ?? '🎯');
  const [icon, setIcon]       = useState(goalIconName(initialValues ?? { emoji: '🎯' }));
  const [amount, setAmount]   = useState(
    initialValues ? String(initialValues.targetAmount ?? '') : '',
  );

  // `assets` is the picker list (non-account assets). `allAssets` holds every
  // Net Worth row so an old account-mirror link can be read as its account.
  const assetsForLookup = allAssets ?? assets;

  // Goals link accounts by account id (see lib/goals.js linkedAccountIds).
  // An older goal may still hold the account's mirror asset id; read it as
  // the account so the chip shows selected and saving converts it.
  const [initialLinks] = useState(() => migrateGoalAccountLinks({
    kind: 'save',
    linkedAssetIds: initialValues?.linkedAssetIds ?? [],
    linkedAccountIds: initialValues?.linkedAccountIds ?? [],
  }, assetsForLookup));
  const [linkedAssetIds, setLinkedAssetIds] = useState(initialLinks.linkedAssetIds ?? []);
  const [linkedAccountIds, setLinkedAccountIds] = useState(initialLinks.linkedAccountIds ?? []);
  const [linkedCategoryIds, setLinkedCategoryIds] = useState(
    initialValues?.linkedCategoryIds ?? [],
  );

  const [deadline, setDeadline] = useState(
    initialValues?.deadline ? new Date(initialValues.deadline) : null,
  );
  const [showDeadlinePicker, setShowDeadlinePicker] = useState(false);

  const [startDate, setStartDate] = useState(
    initialValues?.startDate ? new Date(initialValues.startDate) : null,
  );
  const [showStartPicker, setShowStartPicker] = useState(false);

  const [error, setError] = useState(null);

  const isNew = !initialValues?.id;
  const [countMode, setCountMode] = useState(
    initialValues?.kind === 'save' || !initialValues ? (initialValues?.countMode ?? (isNew ? 'added' : goalCountMode(initialValues))) : 'added',
  );
  // Money already added to this goal keeps counting, so the switch can't be
  // turned off while there is some.
  const addedSoFar = goalAddedTotal(initialValues ?? {});
  const [allowExtra, setAllowExtra] = useState(
    initialValues?.allowExtra === true || addedSoFar > 0 || isNew,
  );
  const [startText, setStartText] = useState('');
  const [startAccountId, setStartAccountId] = useState(null);
  const startSource = sources.find((x) => x.account.id === startAccountId) ?? sources[0] ?? null;
  const money = (n) => formatMoneyDisplay(n, baseCurrency, { exact: true });

  // When user switches kind, drop the OTHER kind's linked selection so
  // saving doesn't accidentally carry a stale value through normalization.
  //
  // First-mount guard: this effect ran on every mount, including edit-
  // existing. That silently wiped one of the two link arrays from a
  // Goal that carried both (from a migration or hand-edited backup)
  // before the user had a chance to save. Skip the very first invocation
  // and only clear on genuine kind changes thereafter.
  const kindTouchedRef = useRef(false);
  useEffect(() => {
    if (!kindTouchedRef.current) {
      kindTouchedRef.current = true;
      return;
    }
    if (kind === 'save')      setLinkedCategoryIds([]);
    if (kind === 'spend_cap') {
      setLinkedAssetIds([]);
      setLinkedAccountIds([]);
      setStartDate((current) => current ?? new Date());
    }
  }, [kind]);

  const otherAssets = useMemo(
    () => assets.filter((asset) => !asset.linkedAccountId),
    [assets],
  );

  const toggle = (list, setList, id) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const linkableAccounts = setAsideAccountIds
    ? accounts.filter((a) => !setAsideAccountIds.has(a.id) || linkedAccountIds.includes(a.id))
    : accounts;
  const blockedCount = accounts.length - linkableAccounts.length;

  const toggleAccount = (accountId) => toggle(linkedAccountIds, setLinkedAccountIds, accountId);
  const isAccountSelected = (accountId) => linkedAccountIds.includes(accountId);

  const handleSubmit = () => {
    const target = Number(String(amount).replace(/,/g, ''));
    if (!name.trim()) return setError('Give your goal a name.');
    if (!isFinite(target) || target <= 0) return setError('Enter a positive target.');

    if (kind === 'save' && countMode === 'linked' && linkedAssetIds.length === 0 && linkedAccountIds.length === 0) {
      return setError('Pick at least one account or asset to link, or choose "Money I add".');
    }
    let startEntry = null;
    if (kind === 'save' && countMode === 'added' && isNew && startText.trim()) {
      const amt = parseDepositAmount(startText);
      const problem = goalEntryError({
        type: 'add', amount: amt, accountId: startSource?.account.id, goal: {}, free: startSource?.free ?? 0,
      });
      if (problem) return setError(problem);
      startEntry = { amount: amt, accountId: startSource.account.id };
    }
    if (kind === 'spend_cap' && linkedCategoryIds.length === 0) {
      return setError('Pick at least one expense category to cap.');
    }
    if (kind === 'spend_cap' && !startDate) {
      return setError('Pick a start date so we know when the cap window began.');
    }
    const dateError = goalDateError({ kind, startDate, deadline, isNew: !initialValues?.id });
    if (dateError) return setError(dateError);

    setError(null);
    onSubmit({
      kind,
      name: name.trim(),
      emoji: GOAL_ICONS.find((item) => item.name === icon)?.emoji ?? emoji,
      icon,
      targetAmount: target,
      deadline: deadline ? deadline.toISOString() : null,
      startDate: startDate ? startDate.toISOString() : null,
      linkedAssetIds: kind === 'save' && countMode === 'linked' ? linkedAssetIds : [],
      linkedAccountIds: kind === 'save' && countMode === 'linked' ? linkedAccountIds : [],
      linkedCategoryIds,
      countMode: kind === 'save' ? countMode : undefined,
      allowExtra: kind === 'save' && countMode === 'linked' ? (allowExtra || addedSoFar > 0) : false,
      active: initialValues?.active !== false,
      startEntry,
    });
  };

  return (
    <View>
      {/* Kind selector — only the current kind when it cannot change */}
      <Text style={styles.label}>What kind of goal?</Text>
      <View style={styles.kindGrid}>
        {(lockKind ? [kind] : KINDS).map((k) => {
          const active = k === kind;
          return (
            <TouchableOpacity
              key={k}
              onPress={() => setKind(k)}
              disabled={lockKind}
              style={[styles.kindTile, active && styles.kindTileActive]}
              activeOpacity={0.7}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.kindLabel, active && styles.kindLabelActive]}>{KIND_TILES[k].title}</Text>
              <Text style={styles.kindDetail}>{KIND_TILES[k].detail}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {kind === 'spend_cap' && (
        <Text style={styles.budgetHint}>
          For monthly limits, use Budgets instead.
        </Text>
      )}

      <Text style={styles.label}>Goal name</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={
          kind === 'save' ? 'e.g. House down payment' : 'e.g. Eating out cap'
        }
        placeholderTextColor={themeColors.text.muted}
      />

      <Text style={styles.label}>Icon</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.iconRow}
      >
        {GOAL_ICONS.map((item) => {
          const active = item.name === icon;
          return (
            <TouchableOpacity
              key={item.name}
              onPress={() => {
                setIcon(item.name);
                setEmoji(item.emoji);
              }}
              style={[styles.iconTile, active && styles.iconTileActive]}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={item.label}
            >
              <AppIcon
                name={item.name}
                size={20}
                color={active ? themeColors.accent.primary : themeColors.text.secondary}
              />
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <Text style={styles.label}>Target amount</Text>
      <AmountCalculatorButton value={amount} onChangeText={setAmount}>
        <View style={styles.amountField}>
          <Text style={styles.amountSymbol}>{currencyMeta(baseCurrency).symbol}</Text>
          <TextInput
            style={styles.amountInput}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="500000"
            placeholderTextColor={themeColors.text.muted}
            accessibilityLabel="Target amount"
          />
        </View>
      </AmountCalculatorButton>
      {kind === 'save' && (
        <>
          <Text style={styles.label}>How should this goal count money?</Text>
          {[
            ['added', 'Money I add', 'Add money whenever you can, from any account. It stays there, set aside for this goal.'],
            ['linked', 'Whole accounts I link', 'The full balance of the accounts you pick counts, like EPF or NPS for retirement.'],
          ].map(([mode, title, detail]) => {
            const on = countMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                onPress={() => { setCountMode(mode); setError(null); }}
                style={[styles.modeCard, on && styles.modeCardOn]}
                activeOpacity={0.7}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <View style={[styles.radio, on && styles.radioOn]} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.kindLabel, on && styles.kindLabelActive]}>{title}</Text>
                  <Text style={styles.kindDetail}>{detail}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
          {!isNew && countMode === 'added' && goalCountMode(initialValues) === 'linked' ? (
            <Text style={styles.budgetHint}>The linked accounts stop counting. Only money you add counts from now on.</Text>
          ) : null}
        </>
      )}

      {kind === 'save' && countMode === 'added' && isNew && (
        <View style={styles.startBox}>
          <Text style={styles.startTitle}>Add money now <Text style={styles.kindDetail}>(optional)</Text></Text>
          <View style={styles.amountField}>
            <Text style={styles.amountSymbol}>{currencyMeta(baseCurrency).symbol}</Text>
            <TextInput
              style={styles.amountInput}
              value={startText}
              onChangeText={(v) => { setStartText(v); setError(null); }}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={themeColors.text.muted}
              accessibilityLabel="Add money now"
            />
          </View>
          {sources.length > 0 ? (
            <>
              <Text style={styles.startFrom}>From</Text>
              <View style={styles.chipWrap}>
                {sources.map(({ account, free }) => {
                  const active = startSource?.account.id === account.id;
                  return (
                    <TouchableOpacity
                      key={account.id}
                      onPress={() => setStartAccountId(account.id)}
                      style={[styles.chip, active && styles.chipActive]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {account.label} · {money(Math.max(0, free))} free
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          ) : (
            <Text style={styles.kindDetail}>Add an account first to set money aside from it.</Text>
          )}
          <Text style={styles.kindDetail}>The money stays in that account, set aside for this goal, so it still matches your bank.</Text>
        </View>
      )}

      {kind === 'save' && countMode === 'linked' && (
        <>
          <Text style={styles.label}>Bank accounts</Text>
          {linkableAccounts.length === 0 ? (
            <Text style={styles.emptyHint}>
              {(totalAccountCount ?? 0) > 0
                ? 'Every account is linked to another goal or holds money set aside for one.'
                : 'Create an account below — it syncs to Net Worth and tracks this goal automatically.'}
            </Text>
          ) : (
            <View style={styles.chipWrap}>
              {linkableAccounts.map((account) => {
                const active = isAccountSelected(account.id);
                return (
                  <TouchableOpacity
                    key={account.id}
                    onPress={() => toggleAccount(account.id)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {account.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <QuickAddPickerItem
                kind="account"
                onCreated={(account) => setLinkedAccountIds((ids) => [...new Set([...ids, account.id])])}
              />
            </View>
          )}
          {blockedCount > 0 && linkableAccounts.length > 0 ? (
            <Text style={[styles.kindDetail, { marginTop: 6 }]}>
              {blockedCount === 1 ? 'One account holds' : `${blockedCount} accounts hold`} money set aside for goals, so
              {blockedCount === 1 ? ' it' : ' they'} can't be linked whole. Take that money out first.
            </Text>
          ) : null}
          {linkableAccounts.length === 0 ? (
            <View style={[styles.chipWrap, { marginTop: spacing.sm }]}>
              <QuickAddPickerItem
                kind="account"
                onCreated={(account) => setLinkedAccountIds((ids) => [...new Set([...ids, account.id])])}
              />
            </View>
          ) : null}

          {otherAssets.length > 0 ? (
            <>
              <Text style={styles.label}>Other Net Worth assets</Text>
              <View style={styles.chipWrap}>
                {otherAssets.map((a) => {
                  const active = linkedAssetIds.includes(a.id);
                  const tag = assetPickerTag(a);
                  return (
                    <TouchableOpacity
                      key={a.id}
                      onPress={() => toggle(linkedAssetIds, setLinkedAssetIds, a.id)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <View style={styles.chipInner}>
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {a.name}
                        </Text>
                        {tag ? (
                          <View style={[styles.assetTag, active && styles.assetTagActive]}>
                            <Text style={[styles.assetTagText, active && styles.assetTagTextActive]}>
                              {tag}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          ) : null}

          {linkableAccounts.length === 0 && otherAssets.length === 0 && (totalAssetCount ?? 0) > 0 ? (
            <Text style={[styles.emptyHint, { marginTop: spacing.sm }]}>
              Every Net Worth asset is already linked to another goal. Edit or archive that goal to free one.
            </Text>
          ) : null}

          <View style={styles.switchRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.kindLabel}>Also let me add money from other accounts</Text>
              <Text style={styles.kindDetail}>
                {addedSoFar > 0
                  ? `${money(addedSoFar)} is already added, so this stays on. Take it out to turn this off.`
                  : 'For extra savings on top, like a bonus from your salary account.'}
              </Text>
            </View>
            <Switch
              value={allowExtra || addedSoFar > 0}
              onValueChange={setAllowExtra}
              disabled={addedSoFar > 0}
              trackColor={{ false: themeColors.bg.surfaceAlt, true: themeColors.accent.primary }}
              thumbColor={themeColors.text.onHero}
              accessibilityLabel="Also let me add money from other accounts"
            />
          </View>
        </>
      )}

      {kind === 'spend_cap' && (
        <>
          <Text style={styles.label}>Expense categories to cap</Text>
          <View style={styles.chipWrap}>
            {expenseCategories.map((c) => {
              const active = linkedCategoryIds.includes(c.id);
              return (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => toggle(linkedCategoryIds, setLinkedCategoryIds, c.id)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {c.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <QuickAddPickerItem
              kind="category"
              type="expense"
              onCreated={(item) => setLinkedCategoryIds((ids) => [...new Set([...ids, item.id])])}
            />
          </View>

          <Text style={styles.label}>Start date (window begins)</Text>
          <TouchableOpacity
            onPress={() => setShowStartPicker(true)}
            style={styles.dateChip}
          >
            <Text style={[styles.dateChipText, !startDate && styles.datePlaceholder]}>
              {startDate ? formatDate(startDate) : 'Pick a start date'}
            </Text>
            <AppIcon name="calendar" size={18} color={themeColors.text.muted} />
          </TouchableOpacity>
          {showStartPicker && (
            <DateTimePicker
              value={startDate ?? new Date()}
              mode="date"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={(event, d) => {
                setShowStartPicker(Platform.OS === 'ios');
                if (event.type !== 'dismissed' && d) setStartDate(d);
              }}
            />
          )}
        </>
      )}

      <Text style={styles.label}>
        {kind === 'save' ? 'Target date (optional)' : 'End date'}
      </Text>
      <View style={styles.dateChipRow}>
        <TouchableOpacity
          onPress={() => setShowDeadlinePicker(true)}
          style={[styles.dateChip, { flex: 1 }]}
        >
          <Text style={[styles.dateChipText, !deadline && styles.datePlaceholder]}>
            {deadline ? formatDate(deadline) : 'Pick a date'}
          </Text>
          <AppIcon name="calendar" size={18} color={themeColors.text.muted} />
        </TouchableOpacity>
        {deadline && (
          <TouchableOpacity
            onPress={() => setDeadline(null)}
            style={styles.clearBtn}
          >
            <Text style={styles.clearBtnText}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>
      {showDeadlinePicker && (
        <DateTimePicker
          value={deadline ?? new Date()}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          minimumDate={new Date()}
          onChange={(event, d) => {
            setShowDeadlinePicker(Platform.OS === 'ios');
            if (event.type !== 'dismissed' && d) setDeadline(d);
          }}
        />
      )}

      {error && <Text style={styles.error}>{error}</Text>}

      <View style={styles.actions}>
        {onCancel ? <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onCancel} /> : null}
        <View style={styles.submit}>
          <AppButton label={submitLabel} onPress={handleSubmit} />
        </View>
      </View>
    </View>
  );
}

function formatDate(d) {
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

const makeStyles = (c) => ({
  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: c.text.muted,
    marginTop: 14,
    marginBottom: 6,
  },
  emptyHint: {
    fontSize: 12.5,
    lineHeight: 17,
    color: c.text.secondary,
    padding: spacing.sm,
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: radii.md,
  },

  input: { ...formInput(c), minHeight: 50, paddingVertical: 0, fontWeight: '600' },
  amountField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    paddingLeft: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  amountSymbol: { fontSize: 16, fontWeight: '700', color: c.text.muted },
  amountInput: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '600', color: c.text.primary, paddingVertical: 0 },

  kindGrid: { flexDirection: 'row', gap: 10 },
  kindTile: {
    flex: 1,
    padding: 12,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: 18,
    backgroundColor: c.bg.surface,
  },
  kindTileActive: {
    borderWidth: 2,
    padding: 11,
    borderColor: c.accent.primary,
    backgroundColor: c.accent.primarySoft,
  },
  kindLabel: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  kindLabelActive: { color: c.accent.primary },
  kindDetail: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },

  iconRow: { gap: 10 },
  iconTile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.bg.surfaceAlt,
  },
  iconTileActive: {
    borderWidth: 2,
    borderColor: c.accent.primary,
    backgroundColor: c.accent.primarySoft,
  },

  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  modeCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, marginBottom: 8,
    borderWidth: 1, borderColor: c.border.subtle, borderRadius: 16, backgroundColor: c.bg.surface,
  },
  modeCardOn: { borderWidth: 2, padding: 11, borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: c.border.subtle, marginTop: 2 },
  radioOn: { borderWidth: 5, borderColor: c.accent.primary },
  startBox: {
    marginTop: 8, padding: 12, gap: 8, borderRadius: 16,
    borderWidth: 1, borderStyle: 'dashed', borderColor: c.border.subtle,
  },
  startTitle: { fontSize: 15, fontWeight: '700', color: c.text.primary },
  startFrom: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  switchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, padding: 12,
    borderRadius: 16, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  chipActive: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  assetTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: c.bg.canvas,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  assetTagActive: { backgroundColor: c.bg.surface, borderColor: c.accent.primary },
  assetTagText: { fontSize: 10, fontWeight: '800', color: c.text.secondary, letterSpacing: 0.2 },
  assetTagTextActive: { color: c.accent.primary },
  budgetHint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 8 },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextActive: { fontWeight: '700', color: c.accent.primary },

  dateChipRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  dateChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  dateChipText: { fontSize: 16, fontWeight: '600', color: c.text.primary },
  datePlaceholder: { fontWeight: '500', color: c.text.muted },
  clearBtn: { paddingVertical: 8, paddingHorizontal: 12 },
  clearBtnText: { color: c.accent.primary, fontSize: 13, fontWeight: '700' },

  error: { color: c.state.errorText, fontSize: 12.5, fontWeight: '600', marginTop: spacing.sm },

  actions: { flexDirection: 'row', gap: 10, marginTop: 20 },
  submit: { flex: 1 },
});
