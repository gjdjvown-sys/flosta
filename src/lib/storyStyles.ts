import React from 'react';
import { StoryFontId, StoryTextBgStyle } from '../types';

export const STORY_FONTS: {
  id: StoryFontId;
  label: string;
  className: string;
}[] = [
  { id: 'modern', label: 'حديث', className: 'story-font-modern font-bold' },
  { id: 'classic', label: 'كلاسيك', className: 'story-font-classic font-bold' },
  { id: 'poster', label: 'بوستر', className: 'story-font-poster tracking-wide' },
  { id: 'strong', label: 'عريض', className: 'story-font-strong font-extrabold' },
  { id: 'kufi', label: 'كوفي', className: 'story-font-kufi font-bold' },
  { id: 'typewriter', label: 'آلة كاتبة', className: 'story-font-typewriter font-semibold' },
];

export const STORY_COLORS = [
  '#FFFFFF',
  '#000000',
  '#0095F6',
  '#F43F5E',
  '#F59E0B',
  '#10B981',
  '#A855F7',
  '#22D3EE',
  '#EC4899',
];

export const STORY_BG_GRADIENTS = [
  { id: 'sunset', label: 'غروب', css: 'linear-gradient(155deg, #f97316 0%, #e11d48 52%, #581c87 100%)' },
  { id: 'ocean', label: 'محيط', css: 'linear-gradient(155deg, #0ea5e9 0%, #2563eb 52%, #1e1b4b 100%)' },
  { id: 'royal', label: 'ملكي', css: 'linear-gradient(155deg, #9333ea 0%, #ec4899 50%, #f59e0b 100%)' },
  { id: 'emerald', label: 'زمرد', css: 'linear-gradient(155deg, #10b981 0%, #0f766e 55%, #09090b 100%)' },
  { id: 'noir', label: 'داكن', css: 'linear-gradient(155deg, #27272a 0%, #09090b 55%, #000000 100%)' },
  { id: 'sky', label: 'سماوي', css: 'linear-gradient(155deg, #06b6d4 0%, #3b82f6 55%, #6366f1 100%)' },
];

export const STORY_FILTERS = [
  { id: 'normal', label: 'أصلي', css: '' },
  { id: 'vivid', label: 'نابض', css: 'saturate(1.45) contrast(1.08) brightness(1.03)' },
  { id: 'warm', label: 'دافئ', css: 'sepia(0.28) saturate(1.35) brightness(1.04)' },
  { id: 'cool', label: 'ليلي', css: 'contrast(1.12) saturate(1.15) hue-rotate(-10deg) brightness(0.96)' },
  { id: 'cinema', label: 'سينمائي', css: 'contrast(1.24) saturate(0.85) brightness(0.95)' },
  { id: 'bw', label: 'كلاسيك', css: 'grayscale(1) contrast(1.18)' },
];

export function getStoryFontClass(fontId?: StoryFontId): string {
  return STORY_FONTS.find((f) => f.id === fontId)?.className || 'story-font-modern font-bold';
}

const LIGHT_HEX = new Set(['#FFFFFF', '#F59E0B', '#22D3EE', '#10B981']);

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(0,0,0,${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function getStoryTextVisuals(
  bgStyle: StoryTextBgStyle = 'clean',
  color = '#FFFFFF',
  options?: { shadowEnabled?: boolean; shadowColor?: string }
): { boxClass: string; inlineStyle: React.CSSProperties } {
  const upper = color.toUpperCase();
  const shadowHex = options?.shadowColor || '#000000';
  const hasExplicitShadow = options?.shadowEnabled !== undefined;
  const shadowOn = options?.shadowEnabled === true;

  if (bgStyle === 'solid') {
    const contrast = LIGHT_HEX.has(upper) ? '#09090B' : '#FFFFFF';
    return {
      boxClass: 'px-4 py-1.5 rounded-2xl shadow-xl',
      inlineStyle: {
        backgroundColor: color,
        color: contrast,
        ...(shadowOn
          ? { boxShadow: `0 6px 20px ${hexToRgba(shadowHex, 0.68)}` }
          : {}),
      },
    };
  }

  if (bgStyle === 'dark') {
    if (hasExplicitShadow && !shadowOn) {
      return {
        boxClass: 'px-2 py-1',
        inlineStyle: {
          color,
          textShadow: 'none',
        },
      };
    }
    const bgAlpha = shadowHex.toUpperCase() === '#FFFFFF' ? 0.78 : 0.62;
    return {
      boxClass: 'px-4 py-1.5 rounded-2xl backdrop-blur-md shadow-lg',
      inlineStyle: {
        color,
        backgroundColor: hexToRgba(shadowHex, bgAlpha),
      },
    };
  }

  if (bgStyle === 'neon') {
    const baseGlow = upper === '#000000' ? '#0095F6' : color;
    const glowColor = shadowOn && options?.shadowColor ? shadowHex : baseGlow;
    return {
      boxClass: 'px-2 py-1',
      inlineStyle: {
        color: '#FFFFFF',
        textShadow: `0 0 7px ${glowColor}, 0 0 18px ${glowColor}, 0 0 34px ${glowColor}`,
      },
    };
  }

  if (hasExplicitShadow && !shadowOn) {
    return {
      boxClass: 'px-2 py-1',
      inlineStyle: {
        color,
        textShadow: 'none',
      },
    };
  }

  if (shadowOn) {
    return {
      boxClass: 'px-2 py-1',
      inlineStyle: {
        color,
        textShadow: `0 2px 12px ${hexToRgba(shadowHex, 0.94)}, 0 1px 4px ${hexToRgba(shadowHex, 0.96)}`,
      },
    };
  }

  return {
    boxClass: 'px-2 py-1',
    inlineStyle: {
      color,
      textShadow: '0 2px 12px rgba(0,0,0,0.92), 0 1px 3px rgba(0,0,0,0.95)',
    },
  };
}
