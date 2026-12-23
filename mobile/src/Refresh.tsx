import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePlaceDock } from './Dock';
import { RefreshControl, ScrollView, type ScrollViewProps } from 'react-native';

type Reload = () => unknown;
type Register = (reload:Reload) => () => void;
const RegisterRefresh = createContext<Register | null>(null);

// Expanded panels can supply their own reads. Hidden panels unregister on unmount.
export function RefreshSource({reload, disabled}: {reload:Reload; disabled?:boolean}) {
  const register = useContext(RegisterRefresh);
  const current = useRef(reload);
  current.current = reload;
  useEffect(() => {
    if (register && !disabled) return register(() => current.current());
  }, [register, disabled]);
  return null;
}

export function RefreshScroll({reload, children, ...props}: ScrollViewProps & {
  reload?: Reload; children:ReactNode; ref?: React.Ref<React.ComponentRef<typeof ScrollView>>;
}) {
  const place = usePlaceDock();
  const [sources] = useState(() => new Set<Reload>());
  const [enabled, setEnabled] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const register = useCallback<Register>(fn => {
    sources.add(fn);
    setEnabled(true);
    return () => { sources.delete(fn); setEnabled(sources.size > 0); };
  }, [sources]);
  async function pull() {
    if (refreshing) return;
    setRefreshing(true);
    const reads = [...sources];
    if (reload) reads.push(reload);
    // Show the native translucent spinner through the reads, including fast local responses.
    await Promise.allSettled([new Promise(resolve => setTimeout(resolve, 420)), ...reads.map(async fn => fn())]);
    setRefreshing(false);
  }
  return <RegisterRefresh.Provider value={register}>
    <ScrollView {...props} onScrollEndDrag={place} onMomentumScrollEnd={place} onContentSizeChange={place}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull}
        enabled={!!(enabled || reload) && props.scrollEnabled !== false}
        colors={['#18543a','#579563','#235937']} progressBackgroundColor="rgba(249,255,247,0.90)" />}>
      {children}
    </ScrollView>
  </RegisterRefresh.Provider>;
}
