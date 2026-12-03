import { Text, View } from 'react-native';

import AppIcon from './AppIcon';
import { useTheme } from '../contexts/ThemeContext';
import { categoryGlyph, categoryTint } from '../lib/categoryIcons';

/**
 * A category's icon, emoji or first letter. On a tinted tile by default;
 * `bare` draws just the glyph at `size`, for chips and inline text.
 * `color` overrides the glyph colour, e.g. on a selected chip.
 */
export default function CategoryIcon({ category, size = 40, bare = false, color }) {
  const { isDark, fontFamilyBold } = useTheme();
  const glyph = categoryGlyph(category);
  const tint = categoryTint(category?.color, isDark);
  const glyphSize = bare ? size : Math.round(size * 0.5);
  const foreground = color ?? tint.foreground;

  let content;
  if (glyph.kind === 'icon') {
    content = <AppIcon name={glyph.name} size={glyphSize} color={foreground} />;
  } else if (glyph.kind === 'emoji') {
    content = <Text style={{ fontSize: glyphSize, lineHeight: Math.round(glyphSize * 1.3) }}>{glyph.value}</Text>;
  } else {
    content = (
      <Text
        style={{
          fontSize: Math.round(glyphSize * 0.95),
          fontWeight: fontFamilyBold ? undefined : '800',
          fontFamily: fontFamilyBold || undefined,
          color: foreground,
        }}
      >
        {glyph.value}
      </Text>
    );
  }

  if (bare) return content;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.325),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: tint.background,
      }}
    >
      {content}
    </View>
  );
}
