import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';

const VIEW_RADIUS = 14;
const FRAME_RADIUS = 14;
const FRAME_BORDER = 3;
const FRAME_INSET_TOP_PERCENT = '16%';
const FRAME_INSET_SIDE_PERCENT = '20%';
const LINE_HEIGHT = 2;
const LINE_START_PERCENT = 0.24;
const LINE_END_PERCENT = 0.76;
const LINE_RESTING_PERCENT = '50%';
const LINE_SWEEP_MS = 2400;

export interface ViewfinderProps {
  /** Height of the dark view, in points. */
  height: number;
  /** Holds the line still and draws the frame muted: the view is turned off. */
  still?: boolean;
  /** The camera, which fills the view behind the frame and the line. */
  children?: ReactNode;
}

/** True when the system asks for less motion; true (line still) until the system has answered. */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReduced(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

interface ScanLineProps {
  colour: string;
  height: number;
  reducedMotion: boolean;
}

function ScanLine({ colour, height, reducedMotion }: ScanLineProps) {
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reducedMotion) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, {
          toValue: 1,
          duration: LINE_SWEEP_MS,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(sweep, {
          toValue: 0,
          duration: LINE_SWEEP_MS,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reducedMotion, sweep]);

  const lineLook = {
    position: 'absolute',
    left: FRAME_INSET_SIDE_PERCENT,
    right: FRAME_INSET_SIDE_PERCENT,
    height: LINE_HEIGHT,
    backgroundColor: colour,
  } as const;

  if (reducedMotion) {
    return <View testID="viewfinder-line" style={{ ...lineLook, top: LINE_RESTING_PERCENT }} />;
  }
  const travel = height * (LINE_END_PERCENT - LINE_START_PERCENT);
  return (
    <Animated.View
      testID="viewfinder-line"
      style={{
        ...lineLook,
        top: height * LINE_START_PERCENT,
        transform: [
          { translateY: sweep.interpolate({ inputRange: [0, 1], outputRange: [0, travel] }) },
        ],
      }}
    />
  );
}

/** A dark view with a cyan frame and a moving scan line over its children (the camera). */
export function Viewfinder({ height, still = false, children }: ViewfinderProps) {
  const { colours } = useMobileUi();
  const reducedMotion = useReducedMotion();
  const frameColour = still ? colours.disabled : colours.tones.cyan.base;
  return (
    <View
      testID="viewfinder-view"
      style={{
        height,
        borderRadius: VIEW_RADIUS,
        overflow: 'hidden',
        backgroundColor: colours.inverse,
      }}
    >
      <View testID="viewfinder-camera" style={StyleSheet.absoluteFill}>
        {children}
      </View>
      <View
        testID="viewfinder-frame"
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: FRAME_INSET_TOP_PERCENT,
          bottom: FRAME_INSET_TOP_PERCENT,
          left: FRAME_INSET_SIDE_PERCENT,
          right: FRAME_INSET_SIDE_PERCENT,
          borderWidth: FRAME_BORDER,
          borderColor: frameColour,
          borderRadius: FRAME_RADIUS,
        }}
      />
      <ScanLine colour={frameColour} height={height} reducedMotion={reducedMotion || still} />
    </View>
  );
}
