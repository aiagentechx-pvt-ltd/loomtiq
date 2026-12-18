import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { MessageText } from '../message-text/message-text';

const CARD_GAP = 10;
const VIEW_HEIGHT = 150;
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

export interface ViewfinderCardProps {
  /** The camera, which fills the view behind the frame and the line. */
  children?: ReactNode;
}

/** True when the system asks for less motion; false until the system has answered. */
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
  reducedMotion: boolean;
}

function ScanLine({ colour, reducedMotion }: ScanLineProps) {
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
  const travel = VIEW_HEIGHT * (LINE_END_PERCENT - LINE_START_PERCENT);
  return (
    <Animated.View
      testID="viewfinder-line"
      style={{
        ...lineLook,
        top: VIEW_HEIGHT * LINE_START_PERCENT,
        transform: [
          { translateY: sweep.interpolate({ inputRange: [0, 1], outputRange: [0, travel] }) },
        ],
      }}
    />
  );
}

/** The "Scan your ID badge" card: title, dark view with a frame and a moving line, and a hint. */
export function ViewfinderCard({ children }: ViewfinderCardProps) {
  const { colours } = useMobileUi();
  const reducedMotion = useReducedMotion();
  const frameColour = colours.tones.cyan.base;
  return (
    <View style={{ gap: CARD_GAP }}>
      <MessageText messageKey="floor.signIn.scanTitle" variant="title" />
      <View
        testID="viewfinder-view"
        style={{
          height: VIEW_HEIGHT,
          borderRadius: VIEW_RADIUS,
          overflow: 'hidden',
          backgroundColor: colours.inverse,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {children}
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
        <ScanLine colour={frameColour} reducedMotion={reducedMotion} />
      </View>
      <MessageText messageKey="floor.signIn.scanHint" variant="support" />
    </View>
  );
}
