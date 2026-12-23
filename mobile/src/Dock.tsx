import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

type Control = React.ComponentRef<typeof View>;
type Placement = { controls: Set<Control>; schedule: () => void };
const Dock = createContext<Placement | null>(null);
export function usePlaceDock() { return useContext(Dock)?.schedule; }

export function useDockControl() {
  const dock = useContext(Dock);
  return useCallback((node:Control | null) => {
    if (!dock || !node) return;
    dock.controls.add(node);
    dock.schedule();
    return () => { dock.controls.delete(node); dock.schedule(); };
  }, [dock]);
}

// Keep small trailing affordances visible even when their whole row can be tapped.
export function DockTarget({children}: {children: ReactNode}) {
  const ref = useDockControl();
  const schedule = usePlaceDock();
  return <View ref={ref} onLayout={schedule}>{children}</View>;
}

// Measure only after layout and scrolling, keeping the overlay out of the page's layout.
export function DockArea({children, launcher}: {children:ReactNode; launcher:ReactNode}) {
  const host = useRef<Control>(null);
  const [bottom,setBottom] = useState(12);
  const frame = useRef<number | null>(null);
  const placement = useMemo(() => {
    const controls = new Set<Control>();
    function schedule() {
      if (frame.current !== null) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        const box = host.current?.getBoundingClientRect();
        if (!box) return;
        const size = 58;
        const right = box.right - 16;
        const base = box.bottom - 12;
        const occupied = Array.from(controls, node => node.getBoundingClientRect())
          .filter(r => r.width && r.height && r.left < right && r.right > right-size-4 &&
            r.top < box.bottom && r.bottom > box.top)
          .sort((a,b) => b.bottom - a.bottom);
        // Prefer a blank spot close to the tabs. On a full page protect compact
        // controls first and leave the wide rows reachable from the left.
        const gap = (maxWidth: number) => {
          let edge = base;
          for (const rect of occupied) {
            if (rect.width > maxWidth) continue;
            if (rect.bottom <= edge-size-5) break;
            if (rect.top < edge+5) edge = rect.top-6;
          }
          return base-edge <= Math.min(108, box.height/4) ? Math.round(box.bottom-edge) : null;
        };
        setBottom(gap(Infinity) ?? gap(box.width * 0.6) ?? 12);
      });
    }
    return {controls,schedule};
  }, []);
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);
  return <View ref={host} style={{flex:1}} onLayout={placement.schedule}>
    <Dock.Provider value={launcher ? placement : null}>{children}</Dock.Provider>
    {launcher && <View pointerEvents="box-none" style={{position:'absolute',right:16,bottom,zIndex:8}}>
      {launcher}
    </View>}
  </View>;
}
