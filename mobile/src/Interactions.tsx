import { createContext, useContext, useEffect, useRef } from 'react';
import { Animated, Pressable as NativePressable, type PressableProps } from 'react-native';
import { useDockControl } from './Dock';
import { Icon } from './Icons';

export const Motion = createContext(false);

export function Pressable({style, ...props}: PressableProps) {
  const motion = useContext(Motion);
  const dockRef = useDockControl();
  return <NativePressable ref={dockRef} android_ripple={motion ? {color: 'rgba(115,162,117,0.24)'} : undefined}
    {...props} style={state => [typeof style === 'function' ? style(state) : style,
      state.pressed && (motion ? { transform: [{scale: 0.975}], opacity: 0.85 } : { opacity: 0.8 })]} />;
}

export function Chevron({expanded}: {expanded: boolean}) {
  const motion = useContext(Motion);
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const turn = Animated.timing(value, {toValue: Number(expanded), duration: motion ? 170 : 0, useNativeDriver: true});
    turn.start();
    return () => turn.stop();
  }, [expanded, motion, value]);
  return <Animated.View style={{transform: [{rotate: value.interpolate({inputRange:[0,1], outputRange:['0deg','180deg']})}]}}>
    <Icon name="down" size={20} />
  </Animated.View>;
}
