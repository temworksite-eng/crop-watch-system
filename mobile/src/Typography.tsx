import { forwardRef, type ComponentRef } from 'react';
import { StyleSheet, Text as NativeText, TextInput as NativeInput, type TextProps, type TextInputProps } from 'react-native';

function bodyFont(style: TextProps['style']) {
  const current = StyleSheet.flatten(style);
  if (current?.fontFamily) return undefined;
  const requested = current?.fontWeight;
  const weight = requested === 'bold' ? 700 : Number(requested) || 400;
  const family = weight >= 750 ? 800 : weight >= 650 ? 700 : weight >= 550 ? 600 : weight >= 450 ? 500 : 400;
  return { fontFamily: 'Manrope' + family, fontWeight: 'normal' as const };
}

export const Text = forwardRef<ComponentRef<typeof NativeText>, TextProps>(function Text({ style, ...props }, ref) {
  return <NativeText {...props} ref={ref} style={[style, bodyFont(style)]} />;
});

export const TextInput = forwardRef<ComponentRef<typeof NativeInput>, TextInputProps>(function TextInput({ style, ...props }, ref) {
  return <NativeInput {...props} ref={ref} style={[style, bodyFont(style)]} />;
});

export const bundledFonts = {
  Manrope400: require('../assets/fonts/Manrope-400.ttf'),
  Manrope500: require('../assets/fonts/Manrope-500.ttf'),
  Manrope600: require('../assets/fonts/Manrope-600.ttf'),
  Manrope700: require('../assets/fonts/Manrope-700.ttf'),
  Manrope800: require('../assets/fonts/Manrope-800.ttf'),
  LeagueGothic: require('../assets/fonts/LeagueGothic.ttf'),
};
