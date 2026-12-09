import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ResolvedUiMode, UiLayoutMode } from '../types';

export interface UiModeContextValue {
  selectedUiMode: UiLayoutMode;
  resolvedUiMode: ResolvedUiMode;
  viewportWidth: number;
  isDesktopMode: boolean;
  isTabletMode: boolean;
  isMobileMode: boolean;
  setUiMode: (mode: UiLayoutMode) => void;
}

export function resolveUiMode(
  selected: UiLayoutMode | undefined,
  viewportWidth: number,
  isDesktopApp = false
): ResolvedUiMode {
  if (selected === 'desktop' || selected === 'tablet' || selected === 'mobile') {
    return selected;
  }
  if (isDesktopApp || viewportWidth >= 1120) {
    return 'desktop';
  }
  if (viewportWidth >= 768) {
    return 'tablet';
  }
  return 'mobile';
}

const UiModeContext = createContext<UiModeContextValue>({
  selectedUiMode: 'auto',
  resolvedUiMode: 'desktop',
  viewportWidth: 1280,
  isDesktopMode: true,
  isTabletMode: false,
  isMobileMode: false,
  setUiMode: () => {},
});

export function useViewportWidth(): number {
  const [width, setWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return width;
}

interface UiModeProviderProps {
  selectedUiMode: UiLayoutMode;
  isDesktopApp?: boolean;
  onChangeUiMode: (mode: UiLayoutMode) => void;
  children: React.ReactNode;
}

export const UiModeProvider: React.FC<UiModeProviderProps> = ({
  selectedUiMode,
  isDesktopApp = false,
  onChangeUiMode,
  children,
}) => {
  const viewportWidth = useViewportWidth();
  const resolvedUiMode = useMemo(
    () => resolveUiMode(selectedUiMode, viewportWidth, isDesktopApp),
    [selectedUiMode, viewportWidth, isDesktopApp]
  );

  const value = useMemo<UiModeContextValue>(
    () => ({
      selectedUiMode,
      resolvedUiMode,
      viewportWidth,
      isDesktopMode: resolvedUiMode === 'desktop',
      isTabletMode: resolvedUiMode === 'tablet',
      isMobileMode: resolvedUiMode === 'mobile',
      setUiMode: onChangeUiMode,
    }),
    [selectedUiMode, resolvedUiMode, viewportWidth, onChangeUiMode]
  );

  return React.createElement(UiModeContext.Provider, { value }, children);
};

export function useUiMode(): UiModeContextValue {
  return useContext(UiModeContext);
}
