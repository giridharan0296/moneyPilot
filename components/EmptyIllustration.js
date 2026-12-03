// ----------------------------------------------------------------------------
// EmptyIllustration — small drawings for empty lists: the Money lists
// (expense, income, investment, transfer), Upcoming (repeating, one-off),
// Budgets, Goals and Loans. Drawn in the list's accent colour with a soft
// fill, on the app's surface colour, so they read clearly in light and dark
// mode (unlike the faded 30% line icon they replace). Pure SVG, no image files.
// ----------------------------------------------------------------------------

import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';

import { useThemeColors } from '../contexts/ThemeContext';
import { withAlpha } from '../lib/colorAlpha';

// The kinds drawn below. Not read by the app; tests/regressions.test.js
// parses this list to check every illustration a screen names is drawn.
export const ILLUSTRATIONS = ['expense', 'income', 'investment', 'transfer', 'repeating', 'oneoff', 'budget', 'goal', 'loan', 'insurance', 'holdings', 'assetmix', 'market', 'broker', 'category', 'health', 'account'];

export default function EmptyIllustration({ kind, color, size = 132 }) {
  const c = useThemeColors();
  const stroke = color ?? c.accent.primary;
  const soft = withAlpha(stroke, 0.14);
  const paper = c.bg.surface;
  const line = withAlpha(stroke, 0.45);
  const common = { stroke, strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' };

  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx="60" cy="60" r="56" fill={soft} />
      {kind === 'expense' ? (
        <G>
          {/* Receipt with a torn bottom edge */}
          <Path d="M34 24 h44 v62 l-5.5 -5 l-5.5 5 l-5.5 -5 l-5.5 5 l-5.5 -5 l-5.5 5 l-5.5 -5 l-5.5 5 z" fill={paper} {...common} />
          <Line x1="43" y1="38" x2="69" y2="38" stroke={line} strokeWidth="3" strokeLinecap="round" />
          <Line x1="43" y1="48" x2="63" y2="48" stroke={line} strokeWidth="3" strokeLinecap="round" />
          <Line x1="43" y1="58" x2="66" y2="58" stroke={line} strokeWidth="3" strokeLinecap="round" />
          {/* Coin going out */}
          <Circle cx="82" cy="78" r="15" fill={paper} {...common} />
          <Line x1="75" y1="78" x2="89" y2="78" {...common} />
        </G>
      ) : null}

      {kind === 'income' ? (
        <G>
          {/* Coin coming in */}
          <Circle cx="60" cy="27" r="11" fill={paper} {...common} />
          <Path d="M60 42 v10 M55 47 l5 5 l5 -5" fill="none" {...common} />
          {/* Wallet */}
          <Rect x="28" y="56" width="64" height="40" rx="8" fill={paper} {...common} />
          <Path d="M28 66 h64" fill="none" stroke={line} strokeWidth="3" />
          <Rect x="70" y="72" width="22" height="14" rx="5" fill={soft} {...common} />
          <Circle cx="78" cy="79" r="2.5" fill={stroke} />
        </G>
      ) : null}

      {kind === 'investment' ? (
        <G>
          {/* Rising bars */}
          <Rect x="30" y="72" width="14" height="22" rx="3" fill={paper} {...common} />
          <Rect x="53" y="58" width="14" height="36" rx="3" fill={paper} {...common} />
          <Rect x="76" y="42" width="14" height="52" rx="3" fill={soft} {...common} />
          <Line x1="24" y1="96" x2="96" y2="96" stroke={line} strokeWidth="3" strokeLinecap="round" />
          {/* Up-trend arrow */}
          <Path d="M28 58 L48 42 L60 48 L84 26" fill="none" {...common} />
          <Path d="M74 26 h10 v10" fill="none" {...common} />
        </G>
      ) : null}

      {kind === 'repeating' || kind === 'oneoff' ? (
        <G>
          {/* Calendar page */}
          <Rect x="24" y="30" width="62" height="58" rx="8" fill={paper} {...common} />
          <Path d="M24 46 h62" fill="none" {...common} />
          <Line x1="38" y1="24" x2="38" y2="34" {...common} />
          <Line x1="72" y1="24" x2="72" y2="34" {...common} />
          {/* Day grid: 4 columns x 3 rows */}
          {[0, 1, 2].map((row) => [0, 1, 2, 3].map((col) => {
            const x = 33 + col * 13;
            const y = 56 + row * 10;
            // Repeating: the same weekday marked every week. One-off: one day.
            const marked = kind === 'repeating' ? col === 1 : (row === 1 && col === 2);
            return (
              <Rect
                key={`${row}-${col}`}
                x={x}
                y={y}
                width="8"
                height="5"
                rx="2"
                fill={marked ? stroke : line}
                opacity={marked ? 1 : 0.55}
              />
            );
          }))}
          {kind === 'repeating' ? (
            <G>
              {/* Repeat badge */}
              <Circle cx="86" cy="82" r="16" fill={paper} {...common} />
              <Path d="M78 80 a8 8 0 0 1 14 -4" fill="none" {...common} />
              <Path d="M92 70 v6 h-6" fill="none" {...common} />
              <Path d="M94 84 a8 8 0 0 1 -14 4" fill="none" {...common} />
              <Path d="M80 94 v-6 h6" fill="none" {...common} />
            </G>
          ) : (
            <G>
              {/* Pin badge: one specific date */}
              <Circle cx="86" cy="82" r="16" fill={paper} {...common} />
              <Path d="M86 93 C 80 86, 79 83, 79 80 a7 7 0 0 1 14 0 c0 3 -1 6 -7 13 z" fill={soft} {...common} />
              <Circle cx="86" cy="80" r="2.5" fill={stroke} />
            </G>
          )}
        </G>
      ) : null}

      {kind === 'budget' ? (
        <G>
          {/* Card with a spend gauge and a progress bar */}
          <Rect x="24" y="28" width="72" height="64" rx="10" fill={paper} {...common} />
          <Path d="M40 64 a20 20 0 0 1 40 0" fill="none" stroke={line} strokeWidth="6" strokeLinecap="round" />
          <Path d="M40 64 a20 20 0 0 1 28.3 -18.2" fill="none" stroke={stroke} strokeWidth="6" strokeLinecap="round" />
          <Line x1="60" y1="64" x2="70" y2="50" {...common} />
          <Circle cx="60" cy="64" r="3.5" fill={stroke} />
          <Rect x="36" y="76" width="48" height="6" rx="3" fill={line} />
          <Rect x="36" y="76" width="30" height="6" rx="3" fill={stroke} />
        </G>
      ) : null}

      {kind === 'goal' ? (
        <G>
          {/* Target with an arrow in the centre */}
          <Circle cx="56" cy="64" r="30" fill={paper} {...common} />
          <Circle cx="56" cy="64" r="19" fill={soft} {...common} />
          <Circle cx="56" cy="64" r="8" fill={paper} {...common} />
          <Circle cx="56" cy="64" r="2.5" fill={stroke} />
          {/* Arrow stuck in the centre, feathered tail up-right */}
          <Line x1="58" y1="62" x2="86" y2="34" {...common} />
          <Path d="M86 34 V24 M86 34 H96" fill="none" {...common} />
          <Path d="M91 29 V21 M91 29 H99" fill="none" {...common} />
        </G>
      ) : null}

      {kind === 'loan' ? (
        <G>
          {/* Loan agreement with a folded corner, signature line, % badge */}
          <Path d="M30 24 h38 l14 14 v52 a4 4 0 0 1 -4 4 h-48 a4 4 0 0 1 -4 -4 v-62 a4 4 0 0 1 4 -4 z" fill={paper} {...common} />
          <Path d="M68 24 v14 h14" fill="none" {...common} />
          <Line x1="38" y1="46" x2="60" y2="46" stroke={line} strokeWidth="3" strokeLinecap="round" />
          <Line x1="38" y1="56" x2="70" y2="56" stroke={line} strokeWidth="3" strokeLinecap="round" />
          <Line x1="38" y1="66" x2="64" y2="66" stroke={line} strokeWidth="3" strokeLinecap="round" />
          <Path d="M38 82 c4 -6 8 -6 10 0 s6 6 10 0" fill="none" stroke={line} strokeWidth="3" strokeLinecap="round" />
          {/* Interest badge */}
          <Circle cx="86" cy="82" r="16" fill={paper} {...common} />
          <Line x1="80" y1="88" x2="92" y2="76" {...common} />
          <Circle cx="80.5" cy="77.5" r="2.5" fill={stroke} />
          <Circle cx="91.5" cy="86.5" r="2.5" fill={stroke} />
        </G>
      ) : null}

      {kind === 'insurance' ? (
        <G>
          {/* Shield with a tick */}
          <Path d="M60 22 L88 32 V56 C88 76 76 89 60 96 C44 89 32 76 32 56 V32 Z" fill={paper} {...common} />
          <Path d="M60 32 L79 39 V56 C79 70 71 80 60 85 C49 80 41 70 41 56 V39 Z" fill={soft} stroke={line} strokeWidth="2" strokeLinejoin="round" />
          <Path d="M49 59 l8 8 l15 -16" fill="none" {...common} strokeWidth="4" />
        </G>
      ) : null}

      {kind === 'holdings' ? (
        <G>
          {/* Pie of holdings with a coin */}
          <Circle cx="54" cy="60" r="30" fill={paper} {...common} />
          <Path d="M54 60 V30 A30 30 0 0 1 82.5 69.3 Z" fill={soft} {...common} />
          <Line x1="54" y1="60" x2="31" y2="79" stroke={line} strokeWidth="3" strokeLinecap="round" />
          <Circle cx="88" cy="86" r="14" fill={paper} {...common} />
          <Circle cx="88" cy="86" r="7" fill={soft} stroke={line} strokeWidth="2.5" />
        </G>
      ) : null}

      {kind === 'assetmix' ? (
        <G>
          {/* Card with one split bar and its legend */}
          <Rect x="26" y="28" width="68" height="64" rx="10" fill={paper} {...common} />
          <Rect x="36" y="40" width="48" height="12" rx="4" fill={line} />
          <Rect x="36" y="40" width="34" height="12" rx="4" fill={soft} />
          <Rect x="36" y="40" width="20" height="12" rx="4" fill={stroke} />
          {[0, 1, 2].map((i) => (
            <G key={i}>
              <Circle cx="40" cy={64 + i * 10} r="3" fill={[stroke, soft, line][i]} stroke={i === 1 ? stroke : 'none'} strokeWidth="1.5" />
              <Line x1="48" y1={64 + i * 10} x2={[76, 70, 64][i]} y2={64 + i * 10} stroke={line} strokeWidth="3" strokeLinecap="round" />
            </G>
          ))}
        </G>
      ) : null}

      {kind === 'market' ? (
        <G>
          {/* Globe with a rising-trend badge */}
          <Circle cx="54" cy="58" r="30" fill={paper} {...common} />
          <Path d="M54 28 C40 40 40 76 54 88 C68 76 68 40 54 28 Z" fill={soft} stroke={line} strokeWidth="2.5" />
          <Line x1="24" y1="58" x2="84" y2="58" stroke={line} strokeWidth="2.5" />
          <Path d="M29 44 h50 M29 72 h50" fill="none" stroke={line} strokeWidth="2" />
          <Circle cx="88" cy="86" r="15" fill={paper} {...common} />
          <Path d="M79 92 l6 -6 l4 3 l8 -9" fill="none" {...common} />
          <Path d="M91 80 h6 v6" fill="none" {...common} />
        </G>
      ) : null}

      {kind === 'broker' ? (
        <G>
          {/* Briefcase */}
          <Path d="M48 42 v-6 a5 5 0 0 1 5 -5 h14 a5 5 0 0 1 5 5 v6" fill="none" {...common} />
          <Rect x="24" y="42" width="72" height="50" rx="9" fill={paper} {...common} />
          <Path d="M24 62 h72" fill="none" stroke={line} strokeWidth="3" />
          <Rect x="53" y="56" width="14" height="12" rx="3" fill={soft} {...common} />
        </G>
      ) : null}

      {kind === 'category' ? (
        <G>
          {/* Two price tags */}
          <Path d="M40 26 h30 l20 20 l-22 22 l-28 -28 v-10 a4 4 0 0 1 4 -4 z" fill={soft} {...common} />
          <Path d="M30 42 h32 l22 22 l-22 22 h-32 a4 4 0 0 1 -4 -4 v-36 a4 4 0 0 1 4 -4 z" fill={paper} {...common} />
          <Circle cx="68" cy="64" r="4" fill={paper} {...common} />
          <Line x1="35" y1="57" x2="54" y2="57" stroke={line} strokeWidth="3" strokeLinecap="round" />
          <Line x1="35" y1="68" x2="50" y2="68" stroke={line} strokeWidth="3" strokeLinecap="round" />
        </G>
      ) : null}

      {kind === 'health' ? (
        <G>
          {/* Checklist on a clipboard, with a magnifier */}
          <Rect x="28" y="28" width="54" height="66" rx="7" fill={paper} {...common} />
          <Rect x="44" y="22" width="22" height="11" rx="4" fill={soft} {...common} />
          {[0, 1, 2].map((i) => (
            <G key={i}>
              <Path d={`M37 ${50 + i * 13} l3.5 3.5 l6 -6`} fill="none" {...common} strokeWidth="2.5" />
              <Line x1="52" y1={48 + i * 13} x2={[72, 68, 64][i]} y2={48 + i * 13} stroke={line} strokeWidth="3" strokeLinecap="round" />
            </G>
          ))}
          <Circle cx="86" cy="84" r="15" fill={paper} {...common} />
          <Circle cx="84" cy="82" r="6" fill={soft} {...common} strokeWidth="2.5" />
          <Line x1="88.5" y1="86.5" x2="93" y2="91" {...common} />
        </G>
      ) : null}

      {kind === 'account' ? (
        <G>
          {/* Two bank cards with a + badge */}
          <Rect x="36" y="28" width="60" height="38" rx="7" fill={soft} {...common} />
          <Rect x="22" y="46" width="62" height="40" rx="7" fill={paper} {...common} />
          <Path d="M22 57 h62" fill="none" {...common} />
          <Rect x="30" y="66" width="12" height="9" rx="2" fill={soft} stroke={line} strokeWidth="2" />
          <Line x1="50" y1="78" x2="70" y2="78" stroke={line} strokeWidth="3" strokeLinecap="round" />
          <Circle cx="88" cy="86" r="14" fill={paper} {...common} />
          <Path d="M88 79 v14 M81 86 h14" fill="none" {...common} />
        </G>
      ) : null}

      {kind === 'transfer' ? (
        <G>
          {/* From card (back) and To card (front) */}
          <Rect x="20" y="30" width="46" height="30" rx="6" fill={paper} {...common} />
          <Line x1="27" y1="40" x2="45" y2="40" stroke={line} strokeWidth="3" strokeLinecap="round" />
          <Rect x="54" y="62" width="46" height="30" rx="6" fill={soft} {...common} />
          <Line x1="61" y1="72" x2="79" y2="72" stroke={line} strokeWidth="3" strokeLinecap="round" />
          {/* Arrow from one to the other */}
          <Path d="M72 34 C 88 34, 90 44, 90 54" fill="none" {...common} />
          <Path d="M84 49 l6 6 l6 -6" fill="none" {...common} />
        </G>
      ) : null}
    </Svg>
  );
}
