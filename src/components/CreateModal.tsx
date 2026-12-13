import React, { useEffect, useRef, useState } from 'react';
import {
  applyCloudinaryVideoTrim,
  uploadDataUrlToCloudinary,
  uploadToCloudinary,
} from '../lib/cloudinary';
import { DAILY_REELS_REWARD_POINTS, DAILY_REELS_TARGET } from '../lib/constants';
import {
  buildCreatorReelEngagement,
  db,
  FIRST_REELS_BOOST_LIMIT,
  get,
  getTodayDayKey,
  push,
  ref,
  runTransaction,
  set,
} from '../lib/firebase';
import { isSafeUploadFile } from '../lib/urlSafety';
import {
  getStoryFontClass,
  getStoryTextVisuals,
  STORY_BG_GRADIENTS,
  STORY_COLORS,
  STORY_FILTERS,
  STORY_FONTS,
} from '../lib/storyStyles';
import { sendPushNotification } from '../services/notifications';
import {
  FlostaUser,
  PostItem,
  StoryFontId,
  StoryItem,
  StoryMentionSticker,
  StoryTextBgStyle,
  StoryTextLayer,
} from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { CloseIcon, ImageIcon } from './Icons';
import { VideoTrimmerModal } from './VideoTrimmerModal';
import {
  applyMentionReplacement,
  extractMentionedUsers,
  getActiveMentionQuery,
  MentionAutocomplete,
  RichMentionText,
} from './RichMentionText';

export interface SharedQaDraft {
  prompt: string;
  question: string;
  responderName: string;
  responderUsername: string;
}

interface CreateModalProps {
  currentUser: FlostaUser;
  users: FlostaUser[];
  initialKind?: 'post' | 'reel' | 'story';
  initialSharedQa?: SharedQaDraft | null;
  onClose: () => void;
  onPublished: (kind: 'post' | 'reel' | 'story') => void;
}

type StoryTool = 'none' | 'trim' | 'filter' | 'draw' | 'mention' | 'question' | 'caption';

interface DrawStroke {
  color: string;
  size: number;
  points: { x: number; y: number }[];
}

type SelectedElement =
  | { kind: 'text'; id: string }
  | { kind: 'mention'; username: string }
  | { kind: 'question' }
  | { kind: 'sharedQa' }
  | null;

type DragTarget =
  | { kind: 'text'; id: string }
  | { kind: 'mention'; username: string }
  | { kind: 'question' }
  | { kind: 'sharedQa' };

const QUESTION_CARD_COLORS = ['#FFFFFF', '#18181B', '#0095F6', '#E11D48', '#8B5CF6'];
const TEXT_BG_STYLES: StoryTextBgStyle[] = ['clean', 'dark', 'solid', 'neon'];
const TEXT_BG_LABELS: Record<StoryTextBgStyle, string> = {
  clean: 'بدون خلفية',
  dark: 'إطار داكن',
  solid: 'خلفية بارزة',
  neon: 'توهج نيون',
};

const MENTION_STYLES: ('gradient' | 'dark' | 'light')[] = ['gradient', 'dark', 'light'];

export const CreateModal: React.FC<CreateModalProps> = ({
  currentUser,
  users,
  initialKind = 'post',
  initialSharedQa = null,
  onClose,
  onPublished,
}) => {
  const [kind, setKind] = useState<'post' | 'reel' | 'story'>(initialSharedQa ? 'story' : initialKind);
  const [mediaUrl, setMediaUrl] = useState('');
  const [selectedBlob, setSelectedBlob] = useState<Blob | null>(null);
  const [mediaType, setMediaType] = useState<'image' | 'video' | 'text'>(
    initialSharedQa ? 'text' : 'image'
  );
  const [caption, setCaption] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  // Reels 30s Trimmer state
  const [trimmerTarget, setTrimmerTarget] = useState<{ file: File; duration: number } | null>(null);
  const [reelNeedsServerTrim, setReelNeedsServerTrim] = useState(false);

  // Instagram-style Fullscreen Story Studio states
  const [storyTool, setStoryTool] = useState<StoryTool>('none');
  const [bgGradient, setBgGradient] = useState(STORY_BG_GRADIENTS[0].css);
  const [filterCss, setFilterCss] = useState('');
  const [videoDuration, setVideoDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  // Draggable & scalable text layers
  const [textLayers, setTextLayers] = useState<StoryTextLayer[]>([]);
  const [selectedElement, setSelectedElement] = useState<SelectedElement>(null);

  // Full-screen Instagram Text Editor modal state
  const [textEditorOpen, setTextEditorOpen] = useState(Boolean(initialSharedQa));
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftFont, setDraftFont] = useState<StoryFontId>('modern');
  const [draftColor, setDraftColor] = useState('#FFFFFF');
  const [draftBgStyle, setDraftBgStyle] = useState<StoryTextBgStyle>('dark');
  const [draftAlign, setDraftAlign] = useState<'right' | 'center' | 'left'>('center');
  const [draftScale, setDraftScale] = useState(1.1);

  // Drawing layer
  const [drawColor, setDrawColor] = useState('#FFFFFF');
  const [drawSize, setDrawSize] = useState(5);
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);

  // Draggable mention stickers
  const [mentionSearch, setMentionSearch] = useState('');
  const [mentionStickers, setMentionStickers] = useState<StoryMentionSticker[]>([]);

  // Draggable & customizable Question Sticker
  const [questionEnabled, setQuestionEnabled] = useState(false);
  const [questionPrompt, setQuestionPrompt] = useState('اسألني سؤالاً');
  const [questionColor, setQuestionColor] = useState('#FFFFFF');
  const [questionPos, setQuestionPos] = useState({ x: 50, y: 50, scale: 1 });

  // Draggable Shared Q&A Card
  const [sharedQaPos, setSharedQaPos] = useState({ x: 50, y: 34, scale: 1 });

  // Dragging & snapping feedback
  const [draggingTarget, setDraggingTarget] = useState<DragTarget | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [overTrash, setOverTrash] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const dragSessionRef = useRef<{
    target: DragTarget;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
    lastOverTrash: boolean;
  } | null>(null);

  const hasStoryCanvasReady = kind === 'story' && (Boolean(mediaUrl) || mediaType === 'text');

  const redrawCanvas = (allStrokes: DrawStroke[], pending?: DrawStroke | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const list = pending ? [...allStrokes, pending] : allStrokes;
    for (const stroke of list) {
      if (stroke.points.length < 1) continue;
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i += 1) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      if (stroke.points.length === 1) {
        ctx.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y + 0.1);
      }
      ctx.stroke();
    }
  };

  useEffect(() => {
    redrawCanvas(strokes);
  }, [strokes, mediaUrl, mediaType, kind]);

  useEffect(() => {
    if (textEditorOpen) {
      window.setTimeout(() => textAreaRef.current?.focus(), 40);
    }
  }, [textEditorOpen]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSafeUploadFile(file, 'image-or-video')) {
      setError('نوع الملف غير مدعوم. اختر صورة (JPG/PNG/WebP/GIF) أو فيديو (MP4/WebM/MOV).');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setError('حجم الملف كبير جداً (الحد الأقصى 100 ميجابايت).');
      return;
    }
    setError('');
    setReelNeedsServerTrim(false);
    const isVideo = file.type.startsWith('video/');

    if (!isVideo) {
      if (mediaUrl.startsWith('blob:')) URL.revokeObjectURL(mediaUrl);
      const previewObj = URL.createObjectURL(file);
      setSelectedBlob(file);
      setMediaType('image');
      setVideoDuration(0);
      setTrimStart(0);
      setTrimEnd(0);
      setStrokes([]);
      setMediaUrl(previewObj);
      return;
    }

    const probeUrl = URL.createObjectURL(file);
    const probeVideo = document.createElement('video');
    probeVideo.preload = 'metadata';
    probeVideo.src = probeUrl;

    probeVideo.onloadedmetadata = () => {
      const dur = Number.isFinite(probeVideo.duration) ? probeVideo.duration : 0;
      if (kind === 'reel' && dur > 30) {
        URL.revokeObjectURL(probeUrl);
        setTrimmerTarget({ file, duration: dur });
        return;
      }
      if (mediaUrl.startsWith('blob:')) URL.revokeObjectURL(mediaUrl);
      setSelectedBlob(file);
      setMediaType('video');
      setVideoDuration(dur);
      setTrimStart(0);
      setTrimEnd(dur);
      setStrokes([]);
      setMediaUrl(probeUrl);
    };

    probeVideo.onerror = () => {
      if (mediaUrl.startsWith('blob:')) URL.revokeObjectURL(mediaUrl);
      setSelectedBlob(file);
      setMediaType('video');
      setVideoDuration(0);
      setTrimStart(0);
      setTrimEnd(0);
      setStrokes([]);
      setMediaUrl(probeUrl);
    };
  };

  const handleStartTextStory = () => {
    setError('');
    if (mediaUrl.startsWith('blob:')) URL.revokeObjectURL(mediaUrl);
    setMediaUrl('');
    setSelectedBlob(null);
    setMediaType('text');
    setStrokes([]);
    setStoryTool('none');
    openNewTextEditor();
  };

  const openNewTextEditor = () => {
    setEditingTextId(null);
    setDraftText('');
    setDraftFont('modern');
    setDraftColor('#FFFFFF');
    setDraftBgStyle('dark');
    setDraftAlign('center');
    setDraftScale(1.1);
    setStoryTool('none');
    setSelectedElement(null);
    setTextEditorOpen(true);
  };

  const openEditTextLayer = (layer: StoryTextLayer) => {
    setEditingTextId(layer.id);
    setDraftText(layer.text);
    setDraftFont(layer.fontId);
    setDraftColor(layer.color);
    setDraftBgStyle(layer.bgStyle);
    setDraftAlign(layer.align || 'center');
    setDraftScale(layer.scale);
    setStoryTool('none');
    setTextEditorOpen(true);
  };

  const handleCommitTextLayer = () => {
    const cleaned = draftText.trim();
    if (!cleaned) {
      if (editingTextId) {
        setTextLayers((prev) => prev.filter((l) => l.id !== editingTextId));
      }
      setSelectedElement(null);
      setTextEditorOpen(false);
      return;
    }

    if (editingTextId) {
      setTextLayers((prev) =>
        prev.map((l) =>
          l.id === editingTextId
            ? {
                ...l,
                text: cleaned,
                fontId: draftFont,
                color: draftColor,
                bgStyle: draftBgStyle,
                align: draftAlign,
                scale: draftScale,
              }
            : l
        )
      );
      setSelectedElement({ kind: 'text', id: editingTextId });
    } else {
      const id = `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const offsetIdx = textLayers.length % 4;
      const defaultY = initialSharedQa ? 66 : 44 + offsetIdx * 7;
      const newLayer: StoryTextLayer = {
        id,
        text: cleaned,
        x: 50,
        y: Math.min(78, defaultY),
        scale: draftScale,
        rotation: 0,
        fontId: draftFont,
        color: draftColor,
        bgStyle: draftBgStyle,
        align: draftAlign,
      };
      setTextLayers((prev) => [...prev, newLayer]);
      setSelectedElement({ kind: 'text', id });
    }
    setTextEditorOpen(false);
  };

  // Drawing canvas handlers
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (storyTool !== 'draw') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    const stroke: DrawStroke = { color: drawColor, size: drawSize, points: [pt] };
    activeStrokeRef.current = stroke;
    setIsDrawing(true);
    redrawCanvas(strokes, stroke);
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !activeStrokeRef.current) return;
    const pt = getCanvasPoint(e);
    activeStrokeRef.current.points.push(pt);
    redrawCanvas(strokes, activeStrokeRef.current);
  };

  const handleDrawPointerUp = () => {
    if (!isDrawing || !activeStrokeRef.current) return;
    const completed = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setIsDrawing(false);
    setStrokes((prev) => [...prev, completed]);
  };

  // Drag-and-drop engine for Text Layers, Mention Stickers, Question Sticker & Shared Q&A Card
  const handleElementPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    target: DragTarget,
    origX: number,
    origY: number
  ) => {
    if (storyTool === 'draw' || textEditorOpen) return;
    e.stopPropagation();

    dragSessionRef.current = {
      target,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX,
      origY,
      moved: false,
      lastOverTrash: false,
    };
    setDraggingTarget(target);

    const handleMove = (ev: PointerEvent) => {
      const session = dragSessionRef.current;
      const stage = stageRef.current;
      if (!session || !stage) return;

      const dxPx = ev.clientX - session.startClientX;
      const dyPx = ev.clientY - session.startClientY;
      if (!session.moved && Math.hypot(dxPx, dyPx) < 5) return;
      session.moved = true;

      const rect = stage.getBoundingClientRect();
      let nextX = session.origX + (dxPx / rect.width) * 100;
      let nextY = session.origY + (dyPx / rect.height) * 100;

      nextX = Math.max(6, Math.min(94, nextX));
      nextY = Math.max(8, Math.min(95, nextY));

      const snapX = Math.abs(nextX - 50) < 2.2;
      const snapY = Math.abs(nextY - 50) < 2.2;
      if (snapX) nextX = 50;
      if (snapY) nextY = 50;
      setSnapGuides({ x: snapX, y: snapY });

      const trashHit = session.target.kind !== 'sharedQa' && nextY > 84 && Math.abs(nextX - 50) < 22;
      session.lastOverTrash = trashHit;
      setOverTrash(trashHit);

      if (session.target.kind === 'text') {
        const targetId = session.target.id;
        setTextLayers((prev) =>
          prev.map((l) => (l.id === targetId ? { ...l, x: nextX, y: nextY } : l))
        );
      } else if (session.target.kind === 'mention') {
        const uname = session.target.username;
        setMentionStickers((prev) =>
          prev.map((m) => (m.username === uname ? { ...m, x: nextX, y: nextY } : m))
        );
      } else if (session.target.kind === 'question') {
        setQuestionPos((prev) => ({ ...prev, x: nextX, y: nextY }));
      } else if (session.target.kind === 'sharedQa') {
        setSharedQaPos((prev) => ({ ...prev, x: nextX, y: nextY }));
      }
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);

      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      setDraggingTarget(null);
      setSnapGuides({ x: false, y: false });
      setOverTrash(false);

      if (!session) return;

      if (session.lastOverTrash) {
        if (session.target.kind === 'text') {
          const targetId = session.target.id;
          setTextLayers((prev) => prev.filter((l) => l.id !== targetId));
        } else if (session.target.kind === 'mention') {
          const uname = session.target.username;
          setMentionStickers((prev) => prev.filter((m) => m.username !== uname));
        } else if (session.target.kind === 'question') {
          setQuestionEnabled(false);
        }
        setSelectedElement(null);
        return;
      }

      if (!session.moved) {
        // Click / Tap action
        if (session.target.kind === 'text') {
          const targetId = session.target.id;
          const alreadySelected =
            selectedElement?.kind === 'text' && selectedElement.id === targetId;
          const found = textLayers.find((l) => l.id === targetId);
          if (alreadySelected && found) {
            openEditTextLayer(found);
          } else {
            setSelectedElement({ kind: 'text', id: targetId });
            setStoryTool('none');
          }
        } else if (session.target.kind === 'mention') {
          const uname = session.target.username;
          const alreadySelected =
            selectedElement?.kind === 'mention' && selectedElement.username === uname;
          if (alreadySelected) {
            setMentionStickers((prev) =>
              prev.map((m) => {
                if (m.username !== uname) return m;
                const cur = m.style || 'gradient';
                const nextStyle = MENTION_STYLES[(MENTION_STYLES.indexOf(cur) + 1) % MENTION_STYLES.length];
                return { ...m, style: nextStyle };
              })
            );
          } else {
            setSelectedElement({ kind: 'mention', username: uname });
            setStoryTool('none');
          }
        } else if (session.target.kind === 'question') {
          setSelectedElement({ kind: 'question' });
          setStoryTool('question');
        } else if (session.target.kind === 'sharedQa') {
          setSelectedElement({ kind: 'sharedQa' });
          setStoryTool('none');
        }
      } else {
        setSelectedElement(session.target);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const toggleMentionSticker = (username: string) => {
    setMentionStickers((prev) => {
      const exists = prev.some((m) => m.username === username);
      if (exists) {
        return prev.filter((m) => m.username !== username);
      }
      const idx = prev.length % 4;
      return [
        ...prev,
        {
          username,
          x: 50,
          y: Math.min(76, 62 + idx * 6),
          scale: 1,
          style: 'gradient',
        },
      ];
    });
  };

  // Scale & Rotation helpers for the active selected item
  const getSelectedScale = (): number => {
    if (!selectedElement) return 1;
    if (selectedElement.kind === 'text') {
      return textLayers.find((l) => l.id === selectedElement.id)?.scale ?? 1;
    }
    if (selectedElement.kind === 'mention') {
      return mentionStickers.find((m) => m.username === selectedElement.username)?.scale ?? 1;
    }
    if (selectedElement.kind === 'question') return questionPos.scale;
    if (selectedElement.kind === 'sharedQa') return sharedQaPos.scale;
    return 1;
  };

  const updateSelectedScale = (nextScale: number) => {
    if (!selectedElement) return;
    const clamped = Math.max(0.55, Math.min(2.6, Number(nextScale.toFixed(2))));
    if (selectedElement.kind === 'text') {
      const tid = selectedElement.id;
      setTextLayers((prev) => prev.map((l) => (l.id === tid ? { ...l, scale: clamped } : l)));
    } else if (selectedElement.kind === 'mention') {
      const uname = selectedElement.username;
      setMentionStickers((prev) =>
        prev.map((m) => (m.username === uname ? { ...m, scale: clamped } : m))
      );
    } else if (selectedElement.kind === 'question') {
      setQuestionPos((prev) => ({ ...prev, scale: Math.min(1.4, clamped) }));
    } else if (selectedElement.kind === 'sharedQa') {
      setSharedQaPos((prev) => ({ ...prev, scale: Math.min(1.4, clamped) }));
    }
  };

  const adjustSelectedRotation = (deltaDeg: number | 'reset') => {
    if (!selectedElement || selectedElement.kind !== 'text') return;
    const tid = selectedElement.id;
    setTextLayers((prev) =>
      prev.map((l) =>
        l.id === tid
          ? {
              ...l,
              rotation:
                deltaDeg === 'reset'
                  ? 0
                  : Math.max(-45, Math.min(45, (l.rotation || 0) + deltaDeg)),
            }
          : l
      )
    );
  };

  const deleteSelectedElement = () => {
    if (!selectedElement) return;
    if (selectedElement.kind === 'text') {
      const tid = selectedElement.id;
      setTextLayers((prev) => prev.filter((l) => l.id !== tid));
    } else if (selectedElement.kind === 'mention') {
      const uname = selectedElement.username;
      setMentionStickers((prev) => prev.filter((m) => m.username !== uname));
    } else if (selectedElement.kind === 'question') {
      setQuestionEnabled(false);
    }
    setSelectedElement(null);
  };

  const handleVideoLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid || !Number.isFinite(vid.duration)) return;
    const dur = Math.max(1, Number(vid.duration.toFixed(1)));
    setVideoDuration(dur);
    setTrimStart(0);
    setTrimEnd(dur);
  };

  const handleVideoTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid || kind !== 'story' || trimEnd <= trimStart) return;
    if (vid.currentTime < trimStart || vid.currentTime >= trimEnd) {
      vid.currentTime = trimStart;
    }
  };

  const notifyMentionedUsers = async (
    textInputs: string[],
    explicitHandles: string[],
    targetId: string,
    contextLabel: string
  ) => {
    const combinedText = `${textInputs.join(' ')} ${explicitHandles.map((h) => `@${h}`).join(' ')}`;
    const mentioned = extractMentionedUsers(combinedText, users);
    for (const target of mentioned) {
      if (target.id !== currentUser.id && !target.isOfficial) {
        await sendPushNotification({
          recipientId: target.id,
          sender: currentUser,
          type: 'mention',
          title: `أشار إليك ${currentUser.fullName} (@${currentUser.username})`,
          body: `ذكرك في ${contextLabel}`,
          targetId,
        });
      }
    }
  };

  const handlePublish = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (kind !== 'story' && !mediaUrl) {
      setError('يرجى اختيار صورة أو مقطع فيديو للنشر.');
      return;
    }
    if (kind === 'story' && !mediaUrl && mediaType !== 'text') {
      setError('اختر صورة أو فيديو، أو أنشئ قصة نصية.');
      return;
    }
    if (
      kind === 'story' &&
      mediaType === 'text' &&
      textLayers.length === 0 &&
      strokes.length === 0 &&
      mentionStickers.length === 0 &&
      !questionEnabled &&
      !initialSharedQa
    ) {
      setError('اكتب نصاً أو أضف سؤالاً أو ارسم على القصة قبل النشر.');
      return;
    }

    setLoading(true);
    setUploadProgress(0);
    setError('');
    try {
      const now = Date.now();
      let uploadedMediaUrl = '';
      if (mediaType !== 'text') {
        if (selectedBlob) {
          uploadedMediaUrl = await uploadToCloudinary(
            selectedBlob,
            mediaType === 'video' ? 'video' : 'image',
            (pct) => setUploadProgress(pct)
          );
          if (kind === 'reel' && mediaType === 'video' && reelNeedsServerTrim) {
            uploadedMediaUrl = applyCloudinaryVideoTrim(uploadedMediaUrl, trimStart, trimEnd);
          }
        } else if (mediaUrl && !mediaUrl.startsWith('blob:')) {
          uploadedMediaUrl = mediaUrl;
        }
      }

      if (kind === 'story') {
        const storyRef = push(ref(db, 'stories'));
        const storyId = storyRef.key || String(now);
        let drawingUrl: string | undefined;
        if (strokes.length > 0 && canvasRef.current) {
          const drawingDataUrl = canvasRef.current.toDataURL('image/png');
          drawingUrl = await uploadDataUrlToCloudinary(drawingDataUrl, 'image');
        }

        const allTexts = textLayers.map((l) => l.text);
        const textMentionUsers = extractMentionedUsers(
          `${caption} ${allTexts.join(' ')}`,
          users
        ).map((u) => u.username);
        const stickerHandles = mentionStickers.map((m) => m.username);
        const mergedMentions = Array.from(new Set([...stickerHandles, ...textMentionUsers]));
        const primaryLayer = textLayers[0];

        const storyObj: StoryItem = {
          id: storyId,
          userId: currentUser.id,
          mediaUrl: mediaType === 'text' ? '' : uploadedMediaUrl,
          mediaType,
          caption: caption.trim(),
          ...(mediaType === 'text' ? { bgGradient } : {}),
          ...(filterCss && mediaType !== 'text' ? { filterCss } : {}),
          createdAt: now,
          expiresAt: now + 24 * 60 * 60 * 1000,
          ...(mediaType === 'video' && videoDuration > 0 && trimEnd > trimStart
            ? { trimStart, trimEnd }
            : {}),
          ...(textLayers.length > 0 ? { textLayers } : {}),
          ...(primaryLayer
            ? {
                overlayText: primaryLayer.text,
                overlayColor: primaryLayer.color,
                overlayPosition: 'center',
                overlayStyle: primaryLayer.bgStyle === 'neon' ? 'clean' : primaryLayer.bgStyle,
                overlaySize: primaryLayer.scale > 1.3 ? 'lg' : primaryLayer.scale < 0.85 ? 'sm' : 'md',
              }
            : {}),
          ...(drawingUrl ? { drawingUrl } : {}),
          ...(mergedMentions.length > 0 ? { mentions: mergedMentions } : {}),
          ...(mentionStickers.length > 0 ? { mentionStickers } : {}),
          ...(questionEnabled
            ? {
                questionSticker: {
                  prompt: questionPrompt.trim() || 'اسألني سؤالاً',
                  color: questionColor,
                  x: questionPos.x,
                  y: questionPos.y,
                  scale: questionPos.scale,
                },
              }
            : {}),
          ...(initialSharedQa
            ? {
                sharedQaCard: {
                  ...initialSharedQa,
                  x: sharedQaPos.x,
                  y: sharedQaPos.y,
                  scale: sharedQaPos.scale,
                },
              }
            : {}),
        };

        await set(storyRef, storyObj);
        await notifyMentionedUsers(
          [caption, ...allTexts],
          mergedMentions,
          currentUser.id,
          'قصته (ستوري)'
        );
      } else {
        const postRef = push(ref(db, 'posts'));
        const postId = postRef.key || String(now);
        let engagementPatch: Partial<PostItem> = {};
        if (kind === 'reel') {
          try {
            const postsSnap = await get(ref(db, 'posts'));
            const allPosts = (postsSnap.val() || {}) as Record<string, PostItem>;
            const allReelsCount = Object.values(allPosts).filter(
              (p) => p.type === 'reel'
            ).length;
            if (allReelsCount < FIRST_REELS_BOOST_LIMIT) {
              engagementPatch = buildCreatorReelEngagement(allReelsCount + 1, now);
            }
          } catch {
            // Ignore boost read failure
          }
        }

        const postObj: PostItem = {
          id: postId,
          userId: currentUser.id,
          type: kind,
          mediaUrl: uploadedMediaUrl,
          mediaType: mediaType === 'video' ? 'video' : 'image',
          caption: caption.trim(),
          ...(kind === 'reel' && mediaType === 'video' && trimEnd > trimStart
            ? { trimStart, trimEnd }
            : {}),
          likes: engagementPatch.likes || {},
          ...(typeof engagementPatch.baseLikesCount === 'number'
            ? { baseLikesCount: engagementPatch.baseLikesCount }
            : {}),
          comments: engagementPatch.comments || {},
          sharesCount: engagementPatch.sharesCount || 0,
          viewsCount: engagementPatch.viewsCount || 0,
          ...(engagementPatch.autoBoosted ? { autoBoosted: true } : {}),
          createdAt: now,
        };
        await set(postRef, postObj);
        if (kind === 'reel') {
          try {
            const todayKey = getTodayDayKey(now);
            const allPostsSnap = await get(ref(db, 'posts'));
            const allPostsMap = (allPostsSnap.val() || {}) as Record<string, PostItem>;
            const todayUserReels = Object.values(allPostsMap).filter(
              (p) =>
                p.userId === currentUser.id &&
                p.type === 'reel' &&
                getTodayDayKey(p.createdAt) === todayKey
            );
            if (todayUserReels.length >= DAILY_REELS_TARGET) {
              await runTransaction(ref(db, `users/${currentUser.id}`), (userObj) => {
                if (!userObj || typeof userObj !== 'object') return userObj;
                const u = userObj as FlostaUser;
                if (u.dailyReelTask?.dayKey === todayKey && u.dailyReelTask?.rewarded) {
                  return;
                }
                return {
                  ...u,
                  points: Number(u.points || 0) + DAILY_REELS_REWARD_POINTS,
                  dailyReelTask: {
                    dayKey: todayKey,
                    rewarded: true,
                    clawedBack: false,
                    rewardedAt: now,
                  },
                };
              });
            }
          } catch {
            // Non-blocking daily task update
          }
        }
        await notifyMentionedUsers(
          [caption],
          [],
          postId,
          kind === 'reel' ? 'مقطع ريلز' : 'منشور جديد'
        );
      }
      onPublished(kind);
      onClose();
    } catch (err) {
      console.error(err);
      setError('تعذر رفع الملف أو النشر الآن، يرجى المحاولة مرة أخرى.');
    } finally {
      setLoading(false);
      setUploadProgress(null);
    }
  };

  const activeCaptionQuery = getActiveMentionQuery(caption);
  const activeDraftMentionQuery = textEditorOpen ? getActiveMentionQuery(draftText) : null;

  const filteredMentionUsers = users
    .filter((u) => u.id !== currentUser.id)
    .filter((u) => {
      const q = mentionSearch.trim().toLowerCase();
      if (!q) return true;
      return u.username.toLowerCase().includes(q) || u.fullName.toLowerCase().includes(q);
    })
    .slice(0, 8);

  const isLightQuestionBg = questionColor.toUpperCase() === '#FFFFFF';
  const selectedTextLayer =
    selectedElement?.kind === 'text'
      ? textLayers.find((l) => l.id === selectedElement.id) || null
      : null;

  const cycleBgGradient = () => {
    const idx = STORY_BG_GRADIENTS.findIndex((g) => g.css === bgGradient);
    const next = STORY_BG_GRADIENTS[(idx + 1) % STORY_BG_GRADIENTS.length];
    setBgGradient(next.css);
  };

  // =========================================================================
  // FULL-SCREEN 9:16 INSTAGRAM STORY STUDIO (when media/text story is active)
  // =========================================================================
  if (kind === 'story' && hasStoryCanvasReady) {
    const draftVisuals = getStoryTextVisuals(draftBgStyle, draftColor);
    const draftFontClass = getStoryFontClass(draftFont);

    return (
      <div className="fixed inset-0 z-50 bg-black flex items-center justify-center select-none">
        <div
          className="relative w-full h-full sm:max-w-[430px] sm:h-[94vh] sm:rounded-3xl overflow-hidden bg-zinc-950 border border-zinc-800/70 flex flex-col"
          style={mediaType === 'text' ? { background: bgGradient } : undefined}
        >
          {/* Main Interactive 9:16 Stage */}
          <div
            ref={stageRef}
            onClick={() => {
              if (!textEditorOpen && storyTool !== 'draw') {
                setSelectedElement(null);
              }
            }}
            className="relative flex-1 w-full h-full overflow-hidden"
          >
            {/* Background Photo / Video */}
            {mediaType === 'text' ? null : mediaType === 'video' ? (
              <video
                ref={videoRef}
                src={mediaUrl}
                autoPlay
                loop
                muted={false}
                playsInline
                onLoadedMetadata={handleVideoLoadedMetadata}
                onTimeUpdate={handleVideoTimeUpdate}
                style={filterCss ? { filter: filterCss } : undefined}
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={mediaUrl}
                alt="معاينة القصة"
                style={filterCss ? { filter: filterCss } : undefined}
                className="w-full h-full object-cover"
              />
            )}

            {/* Top subtle scrim for crisp buttons */}
            <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/65 to-transparent pointer-events-none z-10" />

            {/* Drawing Canvas */}
            <canvas
              ref={canvasRef}
              width={360}
              height={640}
              onPointerDown={handleDrawPointerDown}
              onPointerMove={handleDrawPointerMove}
              onPointerUp={handleDrawPointerUp}
              onPointerCancel={handleDrawPointerUp}
              className={`absolute inset-0 w-full h-full touch-none ${
                storyTool === 'draw' ? 'cursor-crosshair z-30' : 'pointer-events-none z-10'
              }`}
            />

            {/* Instagram Snap Alignment Guides */}
            {draggingTarget && snapGuides.x && (
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-sky-400/90 shadow-[0_0_8px_#38bdf8] pointer-events-none z-25" />
            )}
            {draggingTarget && snapGuides.y && (
              <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1.5px] bg-sky-400/90 shadow-[0_0_8px_#38bdf8] pointer-events-none z-25" />
            )}

            {/* Shared Q&A Card (Draggable + Scalable) */}
            {initialSharedQa && (
              <div
                onPointerDown={(e) =>
                  handleElementPointerDown(e, { kind: 'sharedQa' }, sharedQaPos.x, sharedQaPos.y)
                }
                style={{
                  left: `${sharedQaPos.x}%`,
                  top: `${sharedQaPos.y}%`,
                  transform: `translate(-50%, -50%) scale(${sharedQaPos.scale})`,
                }}
                className={`absolute w-[76%] max-w-[290px] z-20 cursor-grab active:cursor-grabbing touch-none ${
                  selectedElement?.kind === 'sharedQa' ? 'ring-2 ring-sky-400/90 rounded-2xl' : ''
                }`}
              >
                <div className="rounded-2xl overflow-hidden bg-white text-zinc-900 shadow-2xl border border-black/10">
                  <div className="bg-zinc-900 text-white px-3.5 py-2 text-[11px] font-bold text-center">
                    {initialSharedQa.prompt}
                  </div>
                  <div className="p-3.5 text-center space-y-1.5">
                    <p className="text-xs font-semibold text-zinc-900 leading-relaxed emoji-native">
                      {initialSharedQa.question}
                    </p>
                    <p className="text-[10px] text-zinc-500" dir="ltr">
                      @{initialSharedQa.responderUsername}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Question Sticker (Draggable + Scalable) */}
            {questionEnabled && (
              <div
                onPointerDown={(e) =>
                  handleElementPointerDown(e, { kind: 'question' }, questionPos.x, questionPos.y)
                }
                style={{
                  left: `${questionPos.x}%`,
                  top: `${questionPos.y}%`,
                  transform: `translate(-50%, -50%) scale(${questionPos.scale})`,
                }}
                className={`absolute w-[76%] max-w-[290px] z-20 cursor-grab active:cursor-grabbing touch-none ${
                  selectedElement?.kind === 'question' ? 'ring-2 ring-sky-400/90 rounded-3xl' : ''
                }`}
              >
                <div
                  style={{ backgroundColor: questionColor }}
                  className={`rounded-3xl p-3.5 pt-6 relative shadow-2xl border ${
                    isLightQuestionBg
                      ? 'border-zinc-200 text-zinc-900'
                      : 'border-white/20 text-white'
                  }`}
                >
                  <div className="absolute -top-4 left-1/2 -translate-x-1/2">
                    <Avatar
                      src={currentUser.avatar}
                      name={currentUser.fullName}
                      size="xs"
                      className="ring-2 ring-white"
                    />
                  </div>
                  <p className="text-xs font-bold text-center mb-2 emoji-native">
                    {questionPrompt.trim() || 'اسألني سؤالاً'}
                  </p>
                  <div
                    className={`h-8 rounded-xl px-3 flex items-center justify-center text-[11px] ${
                      isLightQuestionBg
                        ? 'bg-zinc-100 text-zinc-500'
                        : 'bg-black/25 text-white/80'
                    }`}
                  >
                    اكتب شيئاً...
                  </div>
                </div>
              </div>
            )}

            {/* Draggable Mention Stickers */}
            {mentionStickers.map((sticker) => {
              const isSelected =
                selectedElement?.kind === 'mention' && selectedElement.username === sticker.username;
              const styleMode = sticker.style || 'gradient';
              const pillStyle =
                styleMode === 'light'
                  ? 'bg-white text-zinc-950 border-white/80'
                  : styleMode === 'dark'
                  ? 'bg-black/75 text-white border-white/25 backdrop-blur-md'
                  : 'bg-gradient-to-l from-amber-500 via-rose-500 to-fuchsia-600 text-white border-white/25';

              return (
                <div
                  key={sticker.username}
                  onPointerDown={(e) =>
                    handleElementPointerDown(
                      e,
                      { kind: 'mention', username: sticker.username },
                      sticker.x,
                      sticker.y
                    )
                  }
                  style={{
                    left: `${sticker.x}%`,
                    top: `${sticker.y}%`,
                    transform: `translate(-50%, -50%) scale(${sticker.scale})`,
                  }}
                  className={`absolute z-20 cursor-grab active:cursor-grabbing touch-none ${
                    isSelected ? 'ring-2 ring-sky-400 rounded-xl' : ''
                  }`}
                >
                  <span
                    dir="ltr"
                    className={`inline-block px-3.5 py-1.5 rounded-xl border text-sm font-extrabold tracking-wide shadow-xl ${pillStyle}`}
                  >
                    @{sticker.username}
                  </span>
                </div>
              );
            })}

            {/* Multiple Free-Draggable, Scalable, Rotatable Text Layers */}
            {textLayers.map((layer) => {
              const isSelected =
                selectedElement?.kind === 'text' && selectedElement.id === layer.id;
              const visuals = getStoryTextVisuals(layer.bgStyle, layer.color);
              const fontCls = getStoryFontClass(layer.fontId);
              const alignCls =
                layer.align === 'right'
                  ? 'text-right'
                  : layer.align === 'left'
                  ? 'text-left'
                  : 'text-center';

              return (
                <div
                  key={layer.id}
                  onPointerDown={(e) =>
                    handleElementPointerDown(e, { kind: 'text', id: layer.id }, layer.x, layer.y)
                  }
                  style={{
                    left: `${layer.x}%`,
                    top: `${layer.y}%`,
                    transform: `translate(-50%, -50%) scale(${layer.scale}) rotate(${layer.rotation || 0}deg)`,
                    maxWidth: '88%',
                  }}
                  className={`absolute z-20 cursor-grab active:cursor-grabbing touch-none transition-shadow ${
                    isSelected ? 'ring-1.5 ring-dashed ring-white/85 rounded-2xl p-1' : ''
                  }`}
                >
                  <div
                    style={visuals.inlineStyle}
                    className={`${visuals.boxClass} ${fontCls} ${alignCls} text-xl leading-snug whitespace-pre-wrap break-words emoji-native`}
                  >
                    <RichMentionText text={layer.text} users={users} onMentionClick={() => undefined} />
                  </div>
                </div>
              );
            })}

            {/* Left-Edge Instagram Scale Slider when an element is selected */}
            {selectedElement && !textEditorOpen && !draggingTarget && storyTool !== 'draw' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute left-3 top-1/2 -translate-y-1/2 z-35 flex flex-col items-center gap-2 bg-black/55 backdrop-blur-md border border-white/15 rounded-full py-3 px-1.5"
              >
                <span className="text-[10px] font-bold text-white/90">A+</span>
                <input
                  type="range"
                  min={0.55}
                  max={selectedElement.kind === 'question' || selectedElement.kind === 'sharedQa' ? 1.35 : 2.5}
                  step={0.05}
                  value={getSelectedScale()}
                  onChange={(e) => updateSelectedScale(Number(e.target.value))}
                  aria-label="تغيير الحجم"
                  style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                  className="h-32 accent-white cursor-pointer"
                />
                <span className="text-[9px] font-mono-num text-zinc-300">
                  {getSelectedScale().toFixed(1)}x
                </span>
              </div>
            )}

            {/* Floating Quick Actions Bar for Selected Text / Sticker */}
            {selectedElement && !textEditorOpen && !draggingTarget && storyTool === 'none' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-24 left-1/2 -translate-x-1/2 z-35 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/80 backdrop-blur-md border border-white/20 shadow-2xl whitespace-nowrap"
              >
                {selectedTextLayer && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditTextLayer(selectedTextLayer)}
                      className="px-2.5 py-1 rounded-full bg-white text-black text-[11px] font-bold"
                    >
                      تعديل النص
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustSelectedRotation(-10)}
                      aria-label="تدوير لليسار"
                      className="w-7 h-7 rounded-full bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold flex items-center justify-center"
                    >
                      ↺
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustSelectedRotation('reset')}
                      title="ضبط الاستقامة"
                      className="px-2 py-1 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] font-mono-num"
                    >
                      {selectedTextLayer.rotation || 0}°
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustSelectedRotation(10)}
                      aria-label="تدوير لليمين"
                      className="w-7 h-7 rounded-full bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold flex items-center justify-center"
                    >
                      ↻
                    </button>
                  </>
                )}

                {selectedElement.kind === 'mention' && (
                  <button
                    type="button"
                    onClick={() =>
                      setMentionStickers((prev) =>
                        prev.map((m) => {
                          if (m.username !== selectedElement.username) return m;
                          const cur = m.style || 'gradient';
                          return {
                            ...m,
                            style: MENTION_STYLES[(MENTION_STYLES.indexOf(cur) + 1) % MENTION_STYLES.length],
                          };
                        })
                      )
                    }
                    className="px-3 py-1 rounded-full bg-white text-black text-[11px] font-bold"
                  >
                    تغيير لون المنشن
                  </button>
                )}

                {selectedElement.kind !== 'sharedQa' && (
                  <button
                    type="button"
                    onClick={deleteSelectedElement}
                    aria-label="حذف العنصر"
                    className="w-7 h-7 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white flex items-center justify-center"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14" />
                    </svg>
                  </button>
                )}
              </div>
            )}

            {/* Drag-to-Delete Trash Bin Zone */}
            {draggingTarget && draggingTarget.kind !== 'sharedQa' && (
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-40 pointer-events-none flex flex-col items-center gap-1.5">
                <div
                  className={`w-14 h-14 rounded-full border-2 flex items-center justify-center transition-all duration-150 ${
                    overTrash
                      ? 'bg-rose-600 border-white text-white scale-125 shadow-[0_0_24px_rgba(225,29,72,0.85)]'
                      : 'bg-black/75 border-white/50 text-white'
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-6 h-6">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14" />
                  </svg>
                </div>
                <span className="text-[11px] font-semibold text-white/90 drop-shadow">
                  {overTrash ? 'أفلت للحذف' : 'اسحب هنا للحذف'}
                </span>
              </div>
            )}

            {/* Top Floating Instagram Studio Toolbar */}
            {!textEditorOpen && !draggingTarget && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute top-3.5 inset-x-3.5 z-35 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="إغلاق الاستوديو"
                    className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white flex items-center justify-center hover:bg-black/80"
                  >
                    <CloseIcon className="w-5 h-5" />
                  </button>

                  {!initialSharedQa && (
                    <label
                      title="تغيير الصورة أو الفيديو"
                      className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
                    >
                      <ImageIcon className="w-4 h-4" />
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>

                {storyTool === 'draw' ? (
                  <button
                    type="button"
                    onClick={() => setStoryTool('none')}
                    className="px-4 h-9 rounded-full bg-white text-black text-xs font-bold shadow-lg"
                  >
                    تم
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    {mediaType === 'text' && (
                      <button
                        type="button"
                        onClick={cycleBgGradient}
                        aria-label="تغيير لون الخلفية"
                        title="تغيير الخلفية"
                        style={{ background: bgGradient }}
                        className="w-9 h-9 rounded-full border-2 border-white shadow-lg"
                      />
                    )}

                    {/* Aa Add Text */}
                    <button
                      type="button"
                      onClick={openNewTextEditor}
                      aria-label="كتابة نص"
                      className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white font-display font-extrabold text-sm flex items-center justify-center hover:bg-black/80"
                    >
                      Aa
                    </button>

                    {/* Draw Brush */}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedElement(null);
                        setStoryTool('draw');
                      }}
                      aria-label="رسم"
                      className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white flex items-center justify-center hover:bg-black/80"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-4 h-4">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 20h9M16.5 3.5a2.121 2.121 0 113 3L7 19l-4 1 1-4L16.5 3.5z" />
                      </svg>
                    </button>

                    {/* Mention Sticker */}
                    <button
                      type="button"
                      onClick={() => setStoryTool((t) => (t === 'mention' ? 'none' : 'mention'))}
                      aria-label="منشن صديق"
                      className={`w-10 h-10 rounded-full backdrop-blur-md border text-sm font-mono-num font-bold flex items-center justify-center transition-colors ${
                        storyTool === 'mention' || mentionStickers.length > 0
                          ? 'bg-[#0095F6] border-white/40 text-white'
                          : 'bg-black/55 border-white/15 text-white hover:bg-black/80'
                      }`}
                    >
                      @
                    </button>

                    {/* Question Sticker */}
                    {!initialSharedQa && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!questionEnabled) setQuestionEnabled(true);
                          setStoryTool((t) => (t === 'question' ? 'none' : 'question'));
                        }}
                        aria-label="اسألني سؤال"
                        className={`w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                          storyTool === 'question' || questionEnabled
                            ? 'bg-[#0095F6] border-white/40 text-white'
                            : 'bg-black/55 border-white/15 text-white hover:bg-black/80'
                        }`}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-4 h-4">
                          <circle cx="12" cy="12" r="9" />
                          <path strokeLinecap="round" d="M9.5 9a2.5 2.5 0 014.8.8c0 1.6-2.3 2-2.3 3.4M12 16.5h.01" />
                        </svg>
                      </button>
                    )}

                    {/* Media Filters */}
                    {mediaType !== 'text' && (
                      <button
                        type="button"
                        onClick={() => setStoryTool((t) => (t === 'filter' ? 'none' : 'filter'))}
                        aria-label="فلاتر"
                        className={`w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                          storyTool === 'filter' || filterCss
                            ? 'bg-[#0095F6] border-white/40 text-white'
                            : 'bg-black/55 border-white/15 text-white hover:bg-black/80'
                        }`}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-4 h-4">
                          <circle cx="12" cy="12" r="8" />
                          <path d="M12 4v16M12 12l6.5-4" />
                        </svg>
                      </button>
                    )}

                    {/* Video Trim */}
                    {mediaType === 'video' && (
                      <button
                        type="button"
                        onClick={() => setStoryTool((t) => (t === 'trim' ? 'none' : 'trim'))}
                        aria-label="قص الفيديو"
                        className={`w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                          storyTool === 'trim'
                            ? 'bg-[#0095F6] border-white/40 text-white'
                            : 'bg-black/55 border-white/15 text-white hover:bg-black/80'
                        }`}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-4 h-4">
                          <circle cx="6" cy="6" r="3" />
                          <circle cx="6" cy="18" r="3" />
                          <path strokeLinecap="round" d="M20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12" />
                        </svg>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Draw Palette Overlay */}
            {storyTool === 'draw' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-4 inset-x-3 z-35 bg-black/80 backdrop-blur-md border border-white/15 rounded-2xl p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
                  <div className="flex items-center gap-1.5">
                    {STORY_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setDrawColor(c)}
                        aria-label={`لون الفرشاة ${c}`}
                        style={{ backgroundColor: c }}
                        className={`w-6 h-6 rounded-full border shrink-0 ${
                          drawColor === c ? 'ring-2 ring-sky-400 border-white scale-110' : 'border-white/40'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {[3, 6, 11].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setDrawSize(sz)}
                        className={`w-7 h-7 rounded-full flex items-center justify-center border ${
                          drawSize === sz
                            ? 'bg-white border-white text-black'
                            : 'bg-zinc-900 border-zinc-700 text-white'
                        }`}
                      >
                        <span
                          className="rounded-full bg-current"
                          style={{ width: sz + 2, height: sz + 2 }}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-zinc-300">ارسم بإصبعك مباشرة على القصة</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={strokes.length === 0}
                      onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                      className="px-3 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-[11px] text-white disabled:opacity-40"
                    >
                      تراجع
                    </button>
                    <button
                      type="button"
                      disabled={strokes.length === 0}
                      onClick={() => setStrokes([])}
                      className="px-3 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-[11px] text-rose-400 disabled:opacity-40"
                    >
                      مسح الكل
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Filters Carousel Overlay */}
            {storyTool === 'filter' && mediaType !== 'text' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-20 inset-x-3 z-35 bg-black/80 backdrop-blur-md border border-white/15 rounded-2xl p-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
              >
                {STORY_FILTERS.map((f) => {
                  const active = filterCss === f.css;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilterCss(f.css)}
                      className={`shrink-0 flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-colors ${
                        active
                          ? 'border-white bg-white/15 text-white'
                          : 'border-transparent text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      <div
                        className="w-11 h-14 rounded-lg overflow-hidden bg-zinc-900 border border-white/15"
                        style={f.css ? { filter: f.css } : undefined}
                      >
                        {mediaType === 'image' ? (
                          <img src={mediaUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-sky-500 via-fuchsia-500 to-amber-500" />
                        )}
                      </div>
                      <span className="text-[10px] font-semibold">{f.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Video Trim Overlay */}
            {storyTool === 'trim' && mediaType === 'video' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-20 inset-x-3 z-35 bg-black/85 backdrop-blur-md border border-white/15 rounded-2xl p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs text-white">
                  <span className="font-bold">قص مقطع الفيديو</span>
                  <span className="font-mono-num text-sky-400">
                    {trimStart.toFixed(1)}ث - {trimEnd.toFixed(1)}ث
                  </span>
                </div>
                <label className="block text-[11px] text-zinc-300">
                  بداية المقطع ({trimStart.toFixed(1)}ث)
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.5, videoDuration - 0.5)}
                    step={0.1}
                    value={trimStart}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setTrimStart(val);
                      if (val >= trimEnd - 0.5) {
                        setTrimEnd(Math.min(videoDuration, val + 0.5));
                      }
                      if (videoRef.current) videoRef.current.currentTime = val;
                    }}
                    className="w-full accent-[#0095F6]"
                  />
                </label>
                <label className="block text-[11px] text-zinc-300">
                  نهاية المقطع ({trimEnd.toFixed(1)}ث)
                  <input
                    type="range"
                    min={Math.min(videoDuration, trimStart + 0.5)}
                    max={Math.max(1, videoDuration)}
                    step={0.1}
                    value={trimEnd}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setTrimEnd(Math.max(trimStart + 0.5, val));
                    }}
                    className="w-full accent-[#0095F6]"
                  />
                </label>
              </div>
            )}

            {/* Question Sticker Editor Bottom Sheet */}
            {storyTool === 'question' && !initialSharedQa && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-20 inset-x-3 z-35 bg-zinc-950/95 backdrop-blur-md border border-zinc-800 rounded-2xl p-3.5 space-y-2.5 shadow-2xl"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">تعديل ملصق الأسئلة</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setQuestionEnabled(false);
                        setStoryTool('none');
                      }}
                      className="text-[11px] text-rose-400 hover:underline"
                    >
                      حذف الملصق
                    </button>
                    <button
                      type="button"
                      onClick={() => setStoryTool('none')}
                      className="px-2.5 py-1 rounded-full bg-white text-black text-[11px] font-bold"
                    >
                      تم
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={questionPrompt}
                  onChange={(e) => {
                    setQuestionEnabled(true);
                    setQuestionPrompt(e.target.value);
                  }}
                  placeholder="مثال: اسألني سؤالاً، رأيك بصراحة؟..."
                  className="w-full h-10 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-sky-500"
                />
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-zinc-400">اللون:</span>
                  {QUESTION_CARD_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setQuestionColor(c)}
                      aria-label={`لون بطاقة السؤال ${c}`}
                      style={{ backgroundColor: c }}
                      className={`w-6 h-6 rounded-full border ${
                        questionColor === c ? 'ring-2 ring-sky-400 border-white' : 'border-zinc-700'
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Mention Sticker Picker Sheet */}
            {storyTool === 'mention' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-20 inset-x-3 z-35 bg-zinc-950/95 backdrop-blur-md border border-zinc-800 rounded-2xl p-3 space-y-2.5 shadow-2xl"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">إضافة ملصق @منشن</span>
                  <button
                    type="button"
                    onClick={() => setStoryTool('none')}
                    className="px-2.5 py-1 rounded-full bg-white text-black text-[11px] font-bold"
                  >
                    تم
                  </button>
                </div>
                <input
                  type="text"
                  value={mentionSearch}
                  onChange={(e) => setMentionSearch(e.target.value)}
                  placeholder="ابحث عن صديق..."
                  className="w-full h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                />
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {filteredMentionUsers.map((u) => {
                    const selected = mentionStickers.some((m) => m.username === u.username);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => toggleMentionSticker(u.username)}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl border text-right transition-colors ${
                          selected
                            ? 'bg-sky-500/15 border-sky-500/50'
                            : 'bg-zinc-900 border-zinc-800 hover:bg-zinc-800'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar src={u.avatar} name={u.fullName} size="xs" />
                          <div className="min-w-0">
                            <UserNameBadge
                              name={u.fullName}
                              verified={u.verified}
                              className="text-xs font-bold text-white"
                            />
                            <p className="text-[10px] text-zinc-400 truncate" dir="ltr">
                              @{u.username}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-sky-400">
                          {selected ? 'إزالة' : 'إضافة'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Optional Caption Sheet */}
            {storyTool === 'caption' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-20 inset-x-3 z-35 bg-zinc-950/95 backdrop-blur-md border border-zinc-800 rounded-2xl p-3 space-y-2 shadow-2xl"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">وصف أسفل القصة (اختياري)</span>
                  <button
                    type="button"
                    onClick={() => setStoryTool('none')}
                    className="px-2.5 py-1 rounded-full bg-white text-black text-[11px] font-bold"
                  >
                    تم
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="أضف وصفاً قصيراً أو @منشن..."
                  className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-sky-500 resize-none"
                />
                {activeCaptionQuery !== null && (
                  <MentionAutocomplete
                    query={activeCaptionQuery}
                    users={users}
                    excludeUserId={currentUser.id}
                    onSelect={(u) => setCaption((prev) => applyMentionReplacement(prev, u.username))}
                  />
                )}
              </div>
            )}

            {/* ======================================================= */}
            {/* FULLSCREEN INSTAGRAM TEXT EDITOR OVERLAY                */}
            {/* ======================================================= */}
            {textEditorOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 z-45 bg-black/70 backdrop-blur-sm flex flex-col justify-between p-3.5"
              >
                {/* Top Controls: Done, Background Style, Alignment */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setTextEditorOpen(false)}
                    className="px-3 h-9 rounded-full bg-white/10 text-xs font-semibold text-zinc-200 hover:bg-white/20"
                  >
                    إلغاء
                  </button>

                  <div className="flex items-center gap-2">
                    {/* Text Style Cycle Button */}
                    <button
                      type="button"
                      onClick={() =>
                        setDraftBgStyle((cur) => {
                          const idx = TEXT_BG_STYLES.indexOf(cur);
                          return TEXT_BG_STYLES[(idx + 1) % TEXT_BG_STYLES.length];
                        })
                      }
                      title={TEXT_BG_LABELS[draftBgStyle]}
                      className="h-9 px-3 rounded-full bg-white/15 border border-white/25 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <span className="px-1.5 py-0.5 rounded bg-white text-black text-[10px]">A</span>
                      <span>{TEXT_BG_LABELS[draftBgStyle]}</span>
                    </button>

                    {/* Text Align Cycle Button */}
                    <button
                      type="button"
                      onClick={() =>
                        setDraftAlign((a) =>
                          a === 'center' ? 'right' : a === 'right' ? 'left' : 'center'
                        )
                      }
                      aria-label="محاذاة النص"
                      className="w-9 h-9 rounded-full bg-white/15 border border-white/25 text-white flex items-center justify-center"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-4 h-4">
                        {draftAlign === 'center' ? (
                          <path strokeLinecap="round" d="M4 6h16M7 12h10M5 18h14" />
                        ) : draftAlign === 'right' ? (
                          <path strokeLinecap="round" d="M4 6h16M10 12h10M7 18h13" />
                        ) : (
                          <path strokeLinecap="round" d="M4 6h16M4 12h10M4 18h13" />
                        )}
                      </svg>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCommitTextLayer}
                    className="px-4 h-9 rounded-full bg-white text-black text-xs font-bold shadow-lg"
                  >
                    تم
                  </button>
                </div>

                {/* Left-Side Vertical Font Size Slider (Instagram authentic!) */}
                <div className="absolute left-3 top-1/2 -translate-y-1/2 z-50 flex flex-col items-center gap-2 bg-black/50 border border-white/15 rounded-full py-3 px-1.5">
                  <span className="text-[10px] font-bold text-white">A+</span>
                  <input
                    type="range"
                    min={0.6}
                    max={2.4}
                    step={0.05}
                    value={draftScale}
                    onChange={(e) => setDraftScale(Number(e.target.value))}
                    aria-label="حجم الخط"
                    style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                    className="h-36 accent-white cursor-pointer"
                  />
                  <span className="text-[9px] font-mono-num text-zinc-300">
                    {draftScale.toFixed(1)}x
                  </span>
                </div>

                {/* Live Styled Textarea Canvas */}
                <div className="flex-1 flex flex-col items-center justify-center px-10 overflow-hidden">
                  <div
                    style={{
                      transform: `scale(${Math.min(1.45, Math.max(0.75, draftScale))})`,
                    }}
                    className="w-full flex justify-center transition-transform duration-75"
                  >
                    <textarea
                      ref={textAreaRef}
                      rows={3}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder={
                        initialSharedQa ? 'اكتب ردك على السؤال...' : 'اكتب نصاً...'
                      }
                      style={{
                        ...draftVisuals.inlineStyle,
                        textAlign: draftAlign,
                      }}
                      className={`w-full bg-transparent focus:outline-none resize-none text-2xl leading-snug placeholder:text-white/40 emoji-native ${draftFontClass} ${draftVisuals.boxClass}`}
                    />
                  </div>

                  {activeDraftMentionQuery !== null && (
                    <div className="w-full max-w-xs mt-3">
                      <MentionAutocomplete
                        query={activeDraftMentionQuery}
                        users={users}
                        excludeUserId={currentUser.id}
                        onSelect={(u) =>
                          setDraftText((prev) => applyMentionReplacement(prev, u.username))
                        }
                      />
                    </div>
                  )}
                </div>

                {/* Bottom Controls inside Text Editor: Fonts + Colors */}
                <div className="space-y-3 pb-1">
                  {/* Instagram Font Picker */}
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar px-1">
                    {STORY_FONTS.map((font) => {
                      const active = draftFont === font.id;
                      return (
                        <button
                          key={font.id}
                          type="button"
                          onClick={() => setDraftFont(font.id)}
                          className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs border transition-all ${font.className} ${
                            active
                              ? 'bg-white text-black border-white shadow-lg scale-105'
                              : 'bg-black/60 text-white border-white/25 hover:bg-black/80'
                          }`}
                        >
                          {font.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Instagram Color Dots Row */}
                  <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar py-1">
                    {STORY_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setDraftColor(c)}
                        aria-label={`لون الخط ${c}`}
                        style={{ backgroundColor: c }}
                        className={`w-7 h-7 rounded-full border-2 shrink-0 transition-transform ${
                          draftColor === c
                            ? 'border-white scale-115 ring-2 ring-sky-400'
                            : 'border-white/50'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Instagram Story Publish Bar */}
          {!textEditorOpen && !draggingTarget && storyTool !== 'draw' && (
            <div className="px-3.5 py-3 bg-black/95 border-t border-zinc-900 flex items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-2">
                {!initialSharedQa && (
                  <button
                    type="button"
                    onClick={() => setStoryTool((t) => (t === 'caption' ? 'none' : 'caption'))}
                    className={`h-10 px-3 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      caption.trim() || storyTool === 'caption'
                        ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <span>{caption.trim() ? 'تعديل الوصف' : '+ وصف'}</span>
                  </button>
                )}

                {error && <span className="text-[11px] text-rose-400 truncate max-w-[140px]">{error}</span>}
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => handlePublish()}
                className="flex-1 max-w-[230px] h-11 px-4 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-50 text-black text-xs font-bold flex items-center justify-center gap-2 shadow-xl transition-colors"
              >
                <Avatar src={currentUser.avatar} name={currentUser.fullName} size="xs" />
                <span>
                  {loading
                    ? uploadProgress !== null
                      ? `جاري الرفع ${uploadProgress}%`
                      : 'جاري النشر...'
                    : 'نشر في قصتك'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // STANDARD CREATE MODAL (Post / Reel / Story Initial Media or Text Picker)
  // =========================================================================
  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[94vh] bg-zinc-950 border border-zinc-800 rounded-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
          <h2 className="text-sm font-display font-bold text-white">
            {kind === 'story' ? 'إنشاء قصة جديدة' : 'إنشاء محتوى جديد'}
          </h2>
          <span className="w-9" />
        </div>

        <form onSubmit={handlePublish} className="p-4 space-y-4 overflow-y-auto flex-1">
          {!initialSharedQa && (
            <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-900 rounded-xl border border-zinc-800">
              {[
                { id: 'post', label: 'منشور' },
                { id: 'reel', label: 'ريلز' },
                { id: 'story', label: 'قصة 24س' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    const nextKind = tab.id as 'post' | 'reel' | 'story';
                    setKind(nextKind);
                    setStoryTool('none');
                    if (nextKind !== 'story' && mediaType === 'text') {
                      setMediaType('image');
                    }
                  }}
                  className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                    kind === tab.id ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {mediaUrl && kind !== 'story' ? (
            <div className="relative rounded-2xl overflow-hidden bg-black border border-zinc-800 flex items-center justify-center">
              {mediaType === 'video' ? (
                <video src={mediaUrl} controls className="w-full max-h-72 object-cover" />
              ) : (
                <img src={mediaUrl} alt="معاينة" className="w-full max-h-72 object-cover" />
              )}
              <label className="absolute top-2.5 left-2.5 z-20 px-2.5 py-1 rounded-full bg-black/75 border border-white/15 text-[11px] text-white cursor-pointer hover:bg-black">
                تغيير الملف
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-2.5">
              <label className="block border border-dashed border-zinc-700 hover:border-sky-500 rounded-2xl p-5 text-center cursor-pointer transition-colors bg-zinc-900/40">
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="flex flex-col items-center gap-2 py-4">
                  <div className="w-12 h-12 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold text-white">اختر صورة أو فيديو من جهازك</p>
                  <p className="text-xs text-zinc-400">
                    {kind === 'reel'
                      ? 'يدعم مقاطع الفيديو بالصوت والصورة أو الصور'
                      : kind === 'story'
                      ? 'محرر قصص انستجرام كامل: تحريك، تكبير، خطوط عربية، رسم، ملصق أسئلة'
                      : 'صورة عالية الدقة أو فيديو قصير'}
                  </p>
                </div>
              </label>

              {kind === 'story' && (
                <button
                  type="button"
                  onClick={handleStartTextStory}
                  className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-l from-fuchsia-600/25 via-rose-500/25 to-amber-500/25 border border-zinc-800 hover:border-zinc-600 text-xs font-bold text-white flex items-center justify-center gap-2 transition-colors"
                >
                  <span className="font-display text-sm">Aa</span>
                  <span>إنشاء قصة نصية (بخطوط انستجرام وخلفيات ملونة)</span>
                </button>
              )}
            </div>
          )}

          {kind !== 'story' && (
            <div className="space-y-1.5">
              <label className="block text-xs text-zinc-400">الوصف (اختياري — اكتب @ للمنشن)</label>
              <textarea
                rows={2}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="اكتب وصفاً أو اذكر أصدقاءك بـ @username..."
                className="w-full p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-sky-500 resize-none"
              />
              {activeCaptionQuery !== null && (
                <MentionAutocomplete
                  query={activeCaptionQuery}
                  users={users}
                  excludeUserId={currentUser.id}
                  onSelect={(u) => setCaption((prev) => applyMentionReplacement(prev, u.username))}
                />
              )}
            </div>
          )}

          {loading && uploadProgress !== null && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-sky-400">
                <span>جاري الرفع إلى التخزين السحابي...</span>
                <span className="font-mono-num">{uploadProgress}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-zinc-900 overflow-hidden">
                <div
                  className="h-full bg-[#0095F6] transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {error && <p className="text-xs text-rose-400">{error}</p>}

          {kind !== 'story' && (
            <button
              type="submit"
              disabled={loading || !mediaUrl}
              className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-sm font-semibold transition-colors"
            >
              {loading
                ? uploadProgress !== null
                  ? `جاري الرفع (${uploadProgress}%)...`
                  : 'جاري النشر...'
                : 'نشر الآن'}
            </button>
          )}
        </form>
      </div>

      {trimmerTarget && (
        <VideoTrimmerModal
          file={trimmerTarget.file}
          duration={trimmerTarget.duration}
          maxDuration={30}
          onCancel={() => setTrimmerTarget(null)}
          onConfirm={(res) => {
            if (mediaUrl.startsWith('blob:')) URL.revokeObjectURL(mediaUrl);
            setSelectedBlob(res.blob);
            setMediaUrl(res.previewUrl);
            setMediaType('video');
            setVideoDuration(Math.max(1, res.trimEnd - res.trimStart));
            setTrimStart(res.trimStart);
            setTrimEnd(res.trimEnd);
            setReelNeedsServerTrim(!res.trimmedClientSide);
            setTrimmerTarget(null);
          }}
        />
      )}
    </div>
  );
};
