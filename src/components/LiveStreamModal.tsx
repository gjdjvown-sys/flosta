import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { uploadToCloudinary } from '../lib/cloudinary';
import {
  db,
  onValue,
  push,
  ref,
  remove,
  runTransaction,
  set,
  update,
} from '../lib/firebase';
import { isSafeUploadFile, sanitizeMediaUrl } from '../lib/urlSafety';
import {
  FlostaUser,
  LiveActiveGuest,
  LiveBattleInvite,
  LiveBattleState,
  LiveComment,
  LiveGuestRequest,
  LiveStream,
} from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import {
  CloseIcon,
  CoinIcon,
  GiftBoxIcon,
  HeartIcon,
  ImageIcon,
  MicIcon,
  SendArrowIcon,
  ShareIcon,
  VideoCallIcon,
} from './Icons';

interface LiveStreamModalProps {
  stream: LiveStream;
  currentUser: FlostaUser;
  users: FlostaUser[];
  usersMap: Record<string, FlostaUser>;
  initialStream?: MediaStream | null;
  onClose: () => void;
  onShareLive: (stream: LiveStream) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 4,
};

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

const VIRTUAL_GIFTS = [
  { id: 'rose', name: 'وردة فلوستا', coins: 1 },
  { id: 'coffee', name: 'فنجان قهوة', coins: 15 },
  { id: 'crown', name: 'تاج ذهبي', coins: 75 },
  { id: 'star', name: 'نجمة السماء', coins: 199 },
  { id: 'car', name: 'سيارة فاخرة', coins: 349 },
  { id: 'palace', name: 'قصر فلوستا', coins: 499 },
];

interface FlyingHeart {
  id: number;
  offsetX: number;
}

interface RemoteAudioSinkProps {
  stream: MediaStream | undefined;
  muted?: boolean;
  onAutoplayBlocked: () => void;
}

const RemoteAudioSink: React.FC<RemoteAudioSinkProps> = ({
  stream,
  muted = false,
  onAutoplayBlocked,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !stream) return;
    el.srcObject = stream;
    el.muted = muted;
    el.volume = 1;
    el.play().catch(() => {
      onAutoplayBlocked();
    });
  }, [stream, muted, onAutoplayBlocked]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
};

interface StreamVideoViewProps {
  stream: MediaStream | undefined;
  mirrored?: boolean;
  muted?: boolean;
  trackKey?: string | number;
  className?: string;
}

const StreamVideoView: React.FC<StreamVideoViewProps> = ({
  stream,
  mirrored = false,
  muted = true,
  trackKey = '',
  className = 'w-full h-full object-cover',
}) => {
  const videoElRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoElRef.current;
    if (!el || !stream) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.muted = muted;
    el.play().catch(() => undefined);
  }, [stream, muted, trackKey]);

  return (
    <video
      ref={videoElRef}
      autoPlay
      muted={muted}
      playsInline
      onLoadedMetadata={() => {
        videoElRef.current?.play().catch(() => undefined);
      }}
      className={`${className} ${mirrored ? 'scale-x-[-1]' : ''}`}
    />
  );
};

function describeMediaError(err: unknown, wantVideo: boolean): string {
  const name = (err as { name?: string })?.name || '';
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'يتطلب فتح الكاميرا والميكروفون رابطاً آمناً (HTTPS).';
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'تم رفض إذن الكاميرا/الميكروفون — افتح أذونات الموقع في المتصفح واسمح بالوصول ثم اضغط تشغيل.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return wantVideo
      ? 'لم يتم العثور على كاميرا متصلة بهذا الجهاز.'
      : 'لم يتم العثور على ميكروفون متصل بهذا الجهاز.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'الكاميرا أو الميكروفون قيد الاستخدام من تطبيق أو تبويب آخر.';
  }
  return 'تعذر تشغيل الكاميرا الآن، تحقق من أذونات المتصفح ثم اضغط إعادة المحاولة.';
}

async function acquireLiveMediaStream(
  facingMode: 'user' | 'environment',
  wantVideo: boolean
): Promise<{ stream: MediaStream | null; hasVideo: boolean; errorMsg: string }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return {
      stream: null,
      hasVideo: false,
      errorMsg:
        typeof window !== 'undefined' && !window.isSecureContext
          ? 'يتطلب فتح الكاميرا اتصالاً آمناً HTTPS.'
          : 'المتصفح لا يدعم فتح الكاميرا مباشرة.',
    };
  }

  let lastErr: unknown = null;

  if (wantVideo) {
    const videoAttempts: MediaStreamConstraints[] = [
      {
        video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: AUDIO_CONSTRAINTS,
      },
      {
        video: { facingMode },
        audio: AUDIO_CONSTRAINTS,
      },
      {
        video: true,
        audio: AUDIO_CONSTRAINTS,
      },
      {
        video: true,
        audio: false,
      },
    ];

    for (const constraints of videoAttempts) {
      try {
        const media = await navigator.mediaDevices.getUserMedia(constraints);
        return {
          stream: media,
          hasVideo: media.getVideoTracks().length > 0,
          errorMsg: '',
        };
      } catch (err) {
        lastErr = err;
      }
    }
  }

  // Audio-only fallback
  try {
    const audioStream = await navigator.mediaDevices.getUserMedia({
      audio: AUDIO_CONSTRAINTS,
      video: false,
    });
    return {
      stream: audioStream,
      hasVideo: false,
      errorMsg: wantVideo ? describeMediaError(lastErr, true) : '',
    };
  } catch (err) {
    return {
      stream: null,
      hasVideo: false,
      errorMsg: describeMediaError(lastErr || err, wantVideo),
    };
  }
}

export const LiveStreamModal: React.FC<LiveStreamModalProps> = ({
  stream,
  currentUser,
  users,
  usersMap,
  initialStream = null,
  onClose,
  onShareLive,
}) => {
  const initialHasVideo = Boolean(
    initialStream && initialStream.getVideoTracks().some((t) => t.readyState === 'live')
  );

  const [liveData, setLiveData] = useState<LiveStream>(stream);
  const [commentText, setCommentText] = useState('');
  const [giftDrawerOpen, setGiftDrawerOpen] = useState(false);
  const [giftTargetSide, setGiftTargetSide] = useState<'host' | 'opponent'>('host');
  const [hearts, setHearts] = useState<FlyingHeart[]>([]);
  const [activeGiftBanner, setActiveGiftBanner] = useState<{
    senderName: string;
    giftName: string;
    coins: number;
    targetName?: string;
  } | null>(null);
  const [giftError, setGiftError] = useState('');

  // Local media & controls
  const [localStream, setLocalStream] = useState<MediaStream | null>(() => initialStream);
  const [cameraReady, setCameraReady] = useState(() => initialHasVideo);
  const [cameraOff, setCameraOff] = useState(() => Boolean(initialStream && !initialHasVideo));
  const [screenSharing, setScreenSharing] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mediaNotice, setMediaNotice] = useState('');
  const [mediaRevision, setMediaRevision] = useState(0);

  // Remote WebRTC streams map: broadcasterId -> MediaStream
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [activePeerIds, setActivePeerIds] = useState<string[]>([]);
  const [audioBlocked, setAudioBlocked] = useState(false);

  // TikTok PK Battle & Multi-Guest sheets
  const [battleModalOpen, setBattleModalOpen] = useState(false);
  const [battleDuration, setBattleDuration] = useState<120 | 180 | 300>(180);
  const [battleSearch, setBattleSearch] = useState('');
  const [battleRemainingSec, setBattleRemainingSec] = useState(0);

  const [guestsModalOpen, setGuestsModalOpen] = useState(false);
  const [guestJoinSheetOpen, setGuestJoinSheetOpen] = useState(false);
  const [guestSearch, setGuestSearch] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);

  const localStreamRef = useRef<MediaStream | null>(initialStream);
  const screenBeforeCamOffRef = useRef<boolean>(false);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const isHost = stream.hostId === currentUser.id;
  const host = usersMap[stream.hostId];

  const activeGuestsMap = liveData.activeGuests || {};
  const activeGuestsList = useMemo(
    () => Object.values(activeGuestsMap).sort((a, b) => a.joinedAt - b.joinedAt),
    [activeGuestsMap]
  );
  const guestRequestsList = useMemo(
    () =>
      Object.values(liveData.guestRequests || {}).sort(
        (a, b) => a.createdAt - b.createdAt
      ),
    [liveData.guestRequests]
  );

  const myActiveGuest = activeGuestsMap[currentUser.id];
  const myPendingGuestReq = liveData.guestRequests?.[currentUser.id];
  const battle = liveData.battle || null;
  const isBattleActive = battle?.status === 'active';
  const isBattleFinished = battle?.status === 'finished';
  const isBattleOpponent = Boolean(battle && battle.opponentId === currentUser.id);
  const isPublishing = isHost || Boolean(myActiveGuest) || isBattleOpponent;

  // Listen to real-time LiveStream document + viewer presence
  useEffect(() => {
    const streamRef = ref(db, `liveStreams/${stream.id}`);
    const unsub = onValue(streamRef, (snap) => {
      const val = snap.val() as LiveStream | null;
      if (!val || !val.active) {
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        onCloseRef.current();
        return;
      }
      setLiveData(val);
    });

    // Register presence as active peer for WebRTC delivery & viewer tracking
    const peerPresenceRef = ref(db, `liveStreams/${stream.id}/activePeers/${currentUser.id}`);
    set(peerPresenceRef, {
      userId: currentUser.id,
      joinedAt: Date.now(),
    }).catch(() => undefined);

    if (!isHost) {
      runTransaction(ref(db, `liveStreams/${stream.id}/viewersCount`), (c) => (c || 0) + 1);
      set(ref(db, `liveStreams/${stream.id}/viewerIds/${currentUser.id}`), true).catch(
        () => undefined
      );
    }

    return () => {
      unsub();
      remove(peerPresenceRef).catch(() => undefined);
      if (!isHost) {
        remove(ref(db, `liveStreams/${stream.id}/viewerIds/${currentUser.id}`)).catch(
          () => undefined
        );
        remove(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`)).catch(
          () => undefined
        );
        remove(ref(db, `liveStreams/${stream.id}/guestRequests/${currentUser.id}`)).catch(
          () => undefined
        );
        runTransaction(ref(db, `liveStreams/${stream.id}/viewersCount`), (c) =>
          Math.max(1, (c || 1) - 1)
        );
      }
    };
  }, [stream.id, isHost, currentUser.id]);

  // Listen to activePeers list in the live room
  useEffect(() => {
    const unsubPeers = onValue(ref(db, `liveStreams/${stream.id}/activePeers`), (snap) => {
      const val = (snap.val() || {}) as Record<string, { userId: string }>;
      setActivePeerIds(Object.keys(val).filter((id) => id !== currentUser.id));
    });
    return () => unsubPeers();
  }, [stream.id, currentUser.id]);

  // Acquire camera + microphone whenever user becomes Host, Active Guest, or PK Battle Opponent
  const startOrRetryLocalCamera = useCallback(
    async (wantVideo = true) => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      const res = await acquireLiveMediaStream(facingMode, wantVideo);
      if (!res.stream) {
        localStreamRef.current = null;
        setLocalStream(null);
        setCameraReady(false);
        setCameraOff(true);
        setMediaNotice(res.errorMsg);
        if (isHost) {
          update(ref(db, `liveStreams/${stream.id}`), { hostCameraOff: true }).catch(
            () => undefined
          );
        }
        return;
      }

      localStreamRef.current = res.stream;
      setLocalStream(res.stream);
      const settings = res.stream.getVideoTracks()[0]?.getSettings?.();
      if (settings?.facingMode === 'environment' || settings?.facingMode === 'user') {
        setFacingMode(settings.facingMode);
      }
      setCameraReady(res.hasVideo);
      setCameraOff(!res.hasVideo);
      setMicMuted(false);
      setMediaNotice(res.errorMsg);
      setMediaRevision((r) => r + 1);

      if (isHost) {
        update(ref(db, `liveStreams/${stream.id}`), {
          hostCameraOff: !res.hasVideo,
          hostMuted: false,
        }).catch(() => undefined);
      } else if (myActiveGuest) {
        update(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`), {
          cameraOff: !res.hasVideo,
          muted: false,
        }).catch(() => undefined);
      }
    },
    [facingMode, isHost, myActiveGuest, stream.id, currentUser.id]
  );

  useEffect(() => {
    if (stopTimerRef.current) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }

    if (!isPublishing) {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
        setLocalStream(null);
        setCameraReady(false);
      }
      return;
    }

    // Reuse active pre-acquired stream from Go Live click or StrictMode remount
    const existing = localStreamRef.current;
    if (existing && existing.getTracks().some((t) => t.readyState === 'live')) {
      const hasVid = existing.getVideoTracks().some((t) => t.readyState === 'live');
      setLocalStream(existing);
      setCameraReady(hasVid);
      setCameraOff(!hasVid);
      if (isHost) {
        update(ref(db, `liveStreams/${stream.id}`), {
          hostCameraOff: !hasVid,
          hostMuted: micMuted,
        }).catch(() => undefined);
      }
      return () => {
        stopTimerRef.current = window.setTimeout(() => {
          localStreamRef.current?.getTracks().forEach((t) => t.stop());
          localStreamRef.current = null;
        }, 160);
      };
    }

    let cancelled = false;
    const wantVideo = isHost || isBattleOpponent || !myActiveGuest?.cameraOff;
    acquireLiveMediaStream(facingMode, wantVideo).then((res) => {
      if (cancelled) {
        res.stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      if (!res.stream) {
        setMediaNotice(res.errorMsg);
        setCameraReady(false);
        setCameraOff(true);
        return;
      }
      localStreamRef.current = res.stream;
      setLocalStream(res.stream);
      setCameraReady(res.hasVideo);
      setCameraOff(!res.hasVideo);
      setMicMuted(false);
      setMediaNotice(res.errorMsg);
      setMediaRevision((r) => r + 1);

      if (isHost) {
        update(ref(db, `liveStreams/${stream.id}`), {
          hostCameraOff: !res.hasVideo,
          hostMuted: false,
        }).catch(() => undefined);
      }
    });

    return () => {
      cancelled = true;
      stopTimerRef.current = window.setTimeout(() => {
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }, 160);
    };
    // Only re-run when publishing status flips
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPublishing]);

  // WebRTC Outbound Publisher: When publishing, send live camera+audio to each peer in room
  useEffect(() => {
    if (!isPublishing || !localStream || activePeerIds.length === 0) return;

    const pcs: Record<string, RTCPeerConnection> = {};
    const unsubs: Array<() => void> = [];
    let active = true;

    for (const peerId of activePeerIds) {
      const channelId = `${currentUser.id}__${peerId}`;
      const channelPath = `liveStreams/${stream.id}/channels/${channelId}`;
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcs[peerId] = pc;

      localStream.getTracks().forEach((track) => {
        pc.addTrack(track, localStream);
      });

      pc.onicecandidate = (event) => {
        if (!event.candidate || !active) return;
        const cRef = push(ref(db, `${channelPath}/pubCandidates`));
        set(cRef, JSON.stringify(event.candidate.toJSON())).catch(() => undefined);
      };

      const startOffer = async () => {
        try {
          await remove(ref(db, channelPath)).catch(() => undefined);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (!active) return;
          await set(ref(db, `${channelPath}/offer`), JSON.stringify(offer));
        } catch {
          // Ignore transient offer creation failure
        }
      };
      void startOffer();

      const appliedPeerCands = new Set<string>();
      const pendingPeerCands: RTCIceCandidateInit[] = [];
      let queue = Promise.resolve();
      const isClosed = () => (pc.signalingState as string) === 'closed';

      const unsub = onValue(ref(db, channelPath), (snap) => {
        const val = snap.val() as {
          answer?: string;
          subCandidates?: Record<string, string>;
        } | null;
        if (!val || !active) return;

        queue = queue
          .then(async () => {
            if (!active || isClosed()) return;
            if (val.answer && !pc.currentRemoteDescription) {
              const desc = JSON.parse(val.answer) as RTCSessionDescriptionInit;
              await pc.setRemoteDescription(new RTCSessionDescription(desc));
              while (pendingPeerCands.length > 0) {
                const c = pendingPeerCands.shift();
                if (c) await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
              }
            }
            if (val.subCandidates) {
              for (const [k, raw] of Object.entries(val.subCandidates)) {
                if (appliedPeerCands.has(k)) continue;
                appliedPeerCands.add(k);
                const c = JSON.parse(raw) as RTCIceCandidateInit;
                if (pc.currentRemoteDescription) {
                  await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
                } else {
                  pendingPeerCands.push(c);
                }
              }
            }
          })
          .catch(() => undefined);
      });
      unsubs.push(unsub);
    }

    return () => {
      active = false;
      unsubs.forEach((u) => u());
      Object.entries(pcs).forEach(([peerId, pc]) => {
        pc.close();
        remove(ref(db, `liveStreams/${stream.id}/channels/${currentUser.id}__${peerId}`)).catch(
          () => undefined
        );
      });
    };
  }, [isPublishing, localStream, mediaRevision, activePeerIds.join(','), currentUser.id, stream.id]);

  // WebRTC Inbound Subscriber: Receive live video/audio from Host, Guests, and Battle Opponent
  useEffect(() => {
    let active = true;
    const pcs: Record<string, RTCPeerConnection> = {};
    const streamsMap: Record<string, MediaStream> = {};
    const appliedOffers: Record<string, string> = {};
    const appliedPubCands: Record<string, Set<string>> = {};
    const pendingPubCands: Record<string, RTCIceCandidateInit[]> = {};
    const queues: Record<string, Promise<void>> = {};

    const unsubChannels = onValue(ref(db, `liveStreams/${stream.id}/channels`), (snap) => {
      if (!active) return;
      const allChannels = (snap.val() || {}) as Record<
        string,
        {
          offer?: string;
          answer?: string;
          pubCandidates?: Record<string, string>;
        }
      >;

      const mySuffix = `__${currentUser.id}`;
      const activeBroadcasters = new Set<string>();

      for (const [channelId, data] of Object.entries(allChannels)) {
        if (!channelId.endsWith(mySuffix) || !data?.offer) continue;
        const broadcasterId = channelId.slice(0, channelId.length - mySuffix.length);
        if (!broadcasterId || broadcasterId === currentUser.id) continue;
        activeBroadcasters.add(broadcasterId);

        const channelPath = `liveStreams/${stream.id}/channels/${channelId}`;

        // Recreate peer connection if broadcaster sent a brand-new offer
        if (appliedOffers[channelId] && appliedOffers[channelId] !== data.offer) {
          pcs[channelId]?.close();
          delete pcs[channelId];
          delete appliedPubCands[channelId];
          delete pendingPubCands[channelId];
        }

        if (!pcs[channelId]) {
          const pc = new RTCPeerConnection(RTC_CONFIG);
          pcs[channelId] = pc;
          appliedPubCands[channelId] = new Set();
          pendingPubCands[channelId] = [];
          queues[channelId] = Promise.resolve();

          const bStream = new MediaStream();
          streamsMap[broadcasterId] = bStream;

          pc.ontrack = (event) => {
            if (event.streams?.[0]) {
              event.streams[0].getTracks().forEach((t) => {
                if (!bStream.getTracks().some((ex) => ex.id === t.id)) {
                  bStream.addTrack(t);
                }
              });
            }
            if (event.track && !bStream.getTracks().some((ex) => ex.id === event.track.id)) {
              bStream.addTrack(event.track);
            }
            if (active) {
              setRemoteStreams((prev) => ({
                ...prev,
                [broadcasterId]: new MediaStream(bStream.getTracks()),
              }));
            }
          };

          pc.onicecandidate = (event) => {
            if (!event.candidate || !active) return;
            const cRef = push(ref(db, `${channelPath}/subCandidates`));
            set(cRef, JSON.stringify(event.candidate.toJSON())).catch(() => undefined);
          };
        }

        const pc = pcs[channelId];
        const isClosed = () => (pc.signalingState as string) === 'closed';

        queues[channelId] = (queues[channelId] || Promise.resolve())
          .then(async () => {
            if (!active || isClosed()) return;
            if (data.offer && appliedOffers[channelId] !== data.offer) {
              appliedOffers[channelId] = data.offer;
              const offerDesc = JSON.parse(data.offer) as RTCSessionDescriptionInit;
              await pc.setRemoteDescription(new RTCSessionDescription(offerDesc));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await set(ref(db, `${channelPath}/answer`), JSON.stringify(answer));

              const pending = pendingPubCands[channelId] || [];
              while (pending.length > 0) {
                const cand = pending.shift();
                if (cand) await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
              }
            }

            if (data.pubCandidates) {
              const seen = appliedPubCands[channelId];
              for (const [k, raw] of Object.entries(data.pubCandidates)) {
                if (seen.has(k)) continue;
                seen.add(k);
                const cand = JSON.parse(raw) as RTCIceCandidateInit;
                if (pc.currentRemoteDescription) {
                  await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
                } else {
                  pendingPubCands[channelId].push(cand);
                }
              }
            }
          })
          .catch(() => undefined);
      }

      // Cleanup channels for broadcasters who stopped
      for (const existingChannel of Object.keys(pcs)) {
        const bId = existingChannel.slice(0, existingChannel.length - mySuffix.length);
        if (!activeBroadcasters.has(bId)) {
          pcs[existingChannel].close();
          delete pcs[existingChannel];
          delete appliedOffers[existingChannel];
          setRemoteStreams((prev) => {
            const copy = { ...prev };
            delete copy[bId];
            return copy;
          });
        }
      }
    });

    return () => {
      active = false;
      unsubChannels();
      Object.values(pcs).forEach((pc) => pc.close());
    };
  }, [stream.id, currentUser.id]);

  // Live Battle Countdown Timer & Auto-Winner Determination
  useEffect(() => {
    if (!battle || battle.status !== 'active') {
      setBattleRemainingSec(0);
      return;
    }

    const updateTimer = () => {
      const left = Math.max(0, Math.ceil((battle.endsAt - Date.now()) / 1000));
      setBattleRemainingSec(left);
      if (left === 0 && isHost && battle.status === 'active') {
        const winnerId =
          battle.hostScore > battle.opponentScore
            ? battle.hostId
            : battle.opponentScore > battle.hostScore
              ? battle.opponentId
              : 'draw';
        update(ref(db, `liveStreams/${stream.id}/battle`), {
          status: 'finished',
          winnerId,
        }).catch(() => undefined);
      }
    };

    updateTimer();
    const timer = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timer);
  }, [battle, isHost, stream.id]);

  const handleToggleCamera = async () => {
    if (!localStreamRef.current || localStreamRef.current.getVideoTracks().length === 0) {
      await startOrRetryLocalCamera(true);
      return;
    }
    const nextOff = !cameraOff;
    setCameraOff(nextOff);
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    if (isHost) {
      update(ref(db, `liveStreams/${stream.id}`), { hostCameraOff: nextOff }).catch(
        () => undefined
      );
    } else if (myActiveGuest) {
      update(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`), {
        cameraOff: nextOff,
      }).catch(() => undefined);
    }
  };

  const handleToggleMic = async () => {
    if (!isPublishing) {
      setSpeakerMuted((prev) => !prev);
      return;
    }

    const nextMuted = !micMuted;
    setMicMuted(nextMuted);

    // If audio track was never acquired (or stopped), acquire it synchronously on unmute click
    const currentAudioTracks = localStreamRef.current?.getAudioTracks() || [];
    if (!nextMuted && currentAudioTracks.every((t) => t.readyState !== 'live')) {
      try {
        const audioOnly = await navigator.mediaDevices?.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: false,
        });
        const newTrack = audioOnly?.getAudioTracks()[0];
        if (newTrack) {
          if (localStreamRef.current) {
            currentAudioTracks.forEach((t) => {
              t.stop();
              localStreamRef.current?.removeTrack(t);
            });
            localStreamRef.current.addTrack(newTrack);
            setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
          } else {
            localStreamRef.current = audioOnly;
            setLocalStream(audioOnly);
          }
          setMediaRevision((r) => r + 1);
          setMediaNotice('');
        }
      } catch (err) {
        setMicMuted(true);
        setMediaNotice(describeMediaError(err, false));
        return;
      }
    }

    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });

    if (isHost) {
      update(ref(db, `liveStreams/${stream.id}`), { hostMuted: nextMuted }).catch(
        () => undefined
      );
    } else if (myActiveGuest) {
      update(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`), {
        muted: nextMuted,
      }).catch(() => undefined);
    }
  };

  const stopLiveScreenShare = async () => {
    setScreenSharing(false);
    const currentStream = localStreamRef.current;
    if (currentStream) {
      currentStream.getVideoTracks().forEach((t) => {
        t.onended = null;
        t.stop();
        currentStream.removeTrack(t);
      });
    }

    if (isHost) {
      update(ref(db, `liveStreams/${stream.id}`), { hostScreenSharing: false }).catch(
        () => undefined
      );
    } else if (myActiveGuest) {
      update(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`), {
        screenSharing: false,
      }).catch(() => undefined);
    }

    if (!screenBeforeCamOffRef.current) {
      await startOrRetryLocalCamera(true);
    } else {
      setCameraOff(true);
      setCameraReady(false);
      setMediaRevision((r) => r + 1);
      if (isHost) {
        update(ref(db, `liveStreams/${stream.id}`), { hostCameraOff: true }).catch(() => undefined);
      } else if (myActiveGuest) {
        update(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`), {
          cameraOff: true,
        }).catch(() => undefined);
      }
    }
  };

  const handleToggleScreenShare = async () => {
    if (!isPublishing) return;
    if (screenSharing) {
      await stopLiveScreenShare();
      return;
    }

    setMediaNotice('');
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaNotice('متصفح هذا الجهاز لا يدعم مشاركة الشاشة مباشرة.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: false,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) {
        displayStream.getTracks().forEach((t) => t.stop());
        return;
      }

      screenBeforeCamOffRef.current = cameraOff || !cameraReady;
      screenTrack.onended = () => {
        void stopLiveScreenShare();
      };

      const currentStream = localStreamRef.current;
      if (currentStream) {
        currentStream.getVideoTracks().forEach((t) => {
          t.stop();
          currentStream.removeTrack(t);
        });
        currentStream.addTrack(screenTrack);
        setLocalStream(new MediaStream(currentStream.getTracks()));
      } else {
        localStreamRef.current = displayStream;
        setLocalStream(displayStream);
      }

      setScreenSharing(true);
      setCameraOff(false);
      setCameraReady(true);
      setMediaRevision((r) => r + 1);

      if (isHost) {
        update(ref(db, `liveStreams/${stream.id}`), {
          hostScreenSharing: true,
          hostCameraOff: false,
        }).catch(() => undefined);
      } else if (myActiveGuest) {
        update(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`), {
          screenSharing: true,
          cameraOff: false,
        }).catch(() => undefined);
      }
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      if (name !== 'NotAllowedError' && name !== 'AbortError') {
        setMediaNotice('تعذر بدء مشاركة الشاشة، يرجى المحاولة مرة أخرى.');
      }
    }
  };

  const handleFlipCamera = async () => {
    if (screenSharing) return;
    const nextMode: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextMedia = await navigator.mediaDevices?.getUserMedia({
        video: { facingMode: nextMode },
        audio: false,
      });
      const nextTrack = nextMedia?.getVideoTracks()[0];
      if (!nextTrack) return;

      const currentStream = localStreamRef.current;
      if (currentStream) {
        currentStream.getVideoTracks().forEach((t) => {
          t.stop();
          currentStream.removeTrack(t);
        });
        nextTrack.enabled = !cameraOff;
        currentStream.addTrack(nextTrack);
        setLocalStream(new MediaStream(currentStream.getTracks()));
      } else {
        localStreamRef.current = nextMedia;
        setLocalStream(nextMedia);
      }

      setFacingMode(nextMode);
      setMediaRevision((r) => r + 1);
    } catch {
      // Ignore on single-camera devices
    }
  };

  const handleUploadCoverImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isPublishing) return;
    if (!isSafeUploadFile(file, 'image')) {
      setMediaNotice('نوع الصورة غير مدعوم. اختر JPG أو PNG أو WebP أو GIF.');
      return;
    }
    setUploadingCover(true);
    setMediaNotice('');
    try {
      const url = await uploadToCloudinary(file, 'image');
      // Pause camera video track so the uploaded cover photo displays cleanly (like TikTok cover mode)
      setCameraOff(true);
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = false;
      });
      if (isHost) {
        await update(ref(db, `liveStreams/${stream.id}`), {
          hostCoverImage: url,
          hostCameraOff: true,
        });
      } else if (isBattleOpponent) {
        await update(ref(db, `liveStreams/${stream.id}/battle`), {
          opponentCoverImage: url,
        });
      } else if (myActiveGuest) {
        await update(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`), {
          coverImage: url,
          cameraOff: true,
        });
      }
    } catch {
      setMediaNotice('تعذر رفع الصورة الآن، حاول مرة أخرى.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleClearCoverImage = async () => {
    if (isHost) {
      await update(ref(db, `liveStreams/${stream.id}`), { hostCoverImage: null }).catch(
        () => undefined
      );
    } else if (isBattleOpponent) {
      await update(ref(db, `liveStreams/${stream.id}/battle`), {
        opponentCoverImage: null,
      }).catch(() => undefined);
    } else if (myActiveGuest) {
      await update(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`), {
        coverImage: null,
      }).catch(() => undefined);
    }
  };

  const handleFastTapLike = async (side?: 'host' | 'opponent') => {
    const id = Date.now() + Math.random();
    const offsetX = Math.floor(Math.random() * 54) - 27;
    setHearts((prev) => [...prev.slice(-16), { id, offsetX }]);
    window.setTimeout(() => {
      setHearts((prev) => prev.filter((h) => h.id !== id));
    }, 2200);

    try {
      await runTransaction(ref(db, `liveStreams/${stream.id}/likesCount`), (c) => (c || 0) + 1);
      if (isBattleActive && side) {
        const field = side === 'opponent' ? 'opponentScore' : 'hostScore';
        await runTransaction(
          ref(db, `liveStreams/${stream.id}/battle/${field}`),
          (s) => (s || 0) + 1
        );
      }
    } catch {
      // Ignore transient network hiccup
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed) return;
    const cRef = push(ref(db, `liveStreams/${stream.id}/comments`));
    const item: LiveComment = {
      id: cRef.key || String(Date.now()),
      userId: currentUser.id,
      username: currentUser.username,
      fullName: currentUser.fullName,
      avatar: currentUser.avatar,
      text: trimmed,
      createdAt: Date.now(),
    };
    setCommentText('');
    try {
      await set(cRef, item);
    } catch {
      setCommentText(trimmed);
    }
  };

  const handleSendGift = async (gift: { id: string; name: string; coins: number }) => {
    setGiftError('');
    if ((currentUser.coins || 0) < gift.coins) {
      setGiftError('رصيد العملات الذهبية غير كافٍ. حول نقاطك من المحفظة إلى عملات ذهبية.');
      return;
    }

    const battleTargetId =
      isBattleActive && battle && giftTargetSide === 'opponent'
        ? battle.opponentId
        : host?.id || stream.hostId;
    const battleTargetName =
      isBattleActive && battle && giftTargetSide === 'opponent'
        ? battle.opponentName
        : host?.fullName || 'المضيف';

    try {
      await update(ref(db, `users/${currentUser.id}`), {
        coins: (currentUser.coins || 0) - gift.coins,
      });

      if (battleTargetId && battleTargetId !== currentUser.id) {
        await runTransaction(
          ref(db, `users/${battleTargetId}/coins`),
          (c) => (c || 0) + gift.coins
        );
      }

      if (isBattleActive && battle) {
        const scoreBoost = gift.coins * 10;
        const field = giftTargetSide === 'opponent' ? 'opponentScore' : 'hostScore';
        await runTransaction(
          ref(db, `liveStreams/${stream.id}/battle/${field}`),
          (s) => (s || 0) + scoreBoost
        );
      }

      const cRef = push(ref(db, `liveStreams/${stream.id}/comments`));
      await set(cRef, {
        id: cRef.key || String(Date.now()),
        userId: currentUser.id,
        username: currentUser.username,
        fullName: currentUser.fullName,
        avatar: currentUser.avatar,
        text: isBattleActive
          ? `أرسل ${gift.name} لصالح ${battleTargetName} (+${gift.coins * 10} نقطة جولة)`
          : `أرسل هدية ${gift.name} (${gift.coins} عملة ذهبية)`,
        isGift: true,
        giftName: gift.name,
        giftCoins: gift.coins,
        createdAt: Date.now(),
      });

      setActiveGiftBanner({
        senderName: currentUser.fullName,
        giftName: gift.name,
        coins: gift.coins,
        targetName: isBattleActive ? battleTargetName : undefined,
      });
      window.setTimeout(() => setActiveGiftBanner(null), 3500);
      setGiftDrawerOpen(false);
    } catch {
      setGiftError('تعذر إرسال الهدية الآن، حاول مجدداً.');
    }
  };

  // PK Battle Actions (Host)
  const handleStartBattleWithUser = async (target: FlostaUser, sendInviteOnly: boolean) => {
    if (!isHost) return;
    const now = Date.now();
    const battleId = `pk_${now}`;

    if (sendInviteOnly) {
      const invRef = ref(db, `battleInvites/${target.id}/${battleId}`);
      const invitePayload: LiveBattleInvite = {
        id: battleId,
        streamId: stream.id,
        hostId: currentUser.id,
        hostName: currentUser.fullName,
        hostUsername: currentUser.username,
        hostAvatar: currentUser.avatar || '',
        targetUserId: target.id,
        durationSec: battleDuration,
        status: 'pending',
        createdAt: now,
      };
      await set(invRef, invitePayload);
    }

    const battleObj: LiveBattleState = {
      id: battleId,
      status: 'active',
      hostId: currentUser.id,
      opponentId: target.id,
      opponentName: target.fullName,
      opponentUsername: target.username,
      opponentAvatar: target.avatar || '',
      durationSec: battleDuration,
      startedAt: now,
      endsAt: now + battleDuration * 1000,
      hostScore: 0,
      opponentScore: 0,
    };

    await update(ref(db, `liveStreams/${stream.id}`), { battle: battleObj });
    setBattleModalOpen(false);
  };

  const handleRematchBattle = async () => {
    if (!isHost || !battle) return;
    const now = Date.now();
    await update(ref(db, `liveStreams/${stream.id}/battle`), {
      status: 'active',
      startedAt: now,
      endsAt: now + battle.durationSec * 1000,
      hostScore: 0,
      opponentScore: 0,
      winnerId: null,
    });
  };

  const handleEndBattle = async () => {
    if (!isHost) return;
    await update(ref(db, `liveStreams/${stream.id}`), { battle: null });
  };

  // Multi-Guest ("الكيستات") Actions
  const handleRequestGuest = async (wantsVideo: boolean) => {
    const reqObj: LiveGuestRequest = {
      userId: currentUser.id,
      username: currentUser.username,
      fullName: currentUser.fullName,
      avatar: currentUser.avatar || '',
      wantsVideo,
      createdAt: Date.now(),
    };
    await set(ref(db, `liveStreams/${stream.id}/guestRequests/${currentUser.id}`), reqObj);
    setGuestJoinSheetOpen(false);
  };

  const handleCancelGuestRequest = async () => {
    await remove(ref(db, `liveStreams/${stream.id}/guestRequests/${currentUser.id}`));
  };

  const handleAcceptGuestRequest = async (reqItem: LiveGuestRequest) => {
    if (!isHost || activeGuestsList.length >= 4) return;
    const guestObj: LiveActiveGuest = {
      userId: reqItem.userId,
      username: reqItem.username,
      fullName: reqItem.fullName,
      avatar: reqItem.avatar,
      muted: false,
      cameraOff: !reqItem.wantsVideo,
      joinedAt: Date.now(),
    };
    await Promise.all([
      set(ref(db, `liveStreams/${stream.id}/activeGuests/${reqItem.userId}`), guestObj),
      remove(ref(db, `liveStreams/${stream.id}/guestRequests/${reqItem.userId}`)),
    ]);
  };

  const handleDirectInviteGuest = async (u: FlostaUser) => {
    if (!isHost || activeGuestsList.length >= 4) return;
    const guestObj: LiveActiveGuest = {
      userId: u.id,
      username: u.username,
      fullName: u.fullName,
      avatar: u.avatar || '',
      muted: false,
      cameraOff: false,
      joinedAt: Date.now(),
    };
    await Promise.all([
      set(ref(db, `liveStreams/${stream.id}/activeGuests/${u.id}`), guestObj),
      remove(ref(db, `liveStreams/${stream.id}/guestRequests/${u.id}`)),
    ]);
  };

  const handleRejectGuestRequest = async (userId: string) => {
    if (!isHost) return;
    await remove(ref(db, `liveStreams/${stream.id}/guestRequests/${userId}`));
  };

  const handleToggleGuestMuteByHost = async (guest: LiveActiveGuest) => {
    if (!isHost) return;
    await update(ref(db, `liveStreams/${stream.id}/activeGuests/${guest.userId}`), {
      muted: !guest.muted,
    });
  };

  const handleRemoveGuest = async (userId: string) => {
    if (!isHost && userId !== currentUser.id) return;
    await remove(ref(db, `liveStreams/${stream.id}/activeGuests/${userId}`));
  };

  const handleEndOrLeave = async () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    if (isHost) {
      await update(ref(db, `liveStreams/${stream.id}`), {
        active: false,
        battle: null,
      }).catch(() => undefined);
    } else if (myActiveGuest) {
      await remove(ref(db, `liveStreams/${stream.id}/activeGuests/${currentUser.id}`)).catch(
        () => undefined
      );
    }
    onClose();
  };

  const commentsList = Object.values(liveData.comments || {})
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-18);

  const hostVideoStream = isHost ? localStream || undefined : remoteStreams[stream.hostId];
  const hostHasLiveVideo = isHost
    ? Boolean(localStream && cameraReady && !cameraOff)
    : Boolean(
        remoteStreams[stream.hostId] &&
          remoteStreams[stream.hostId].getVideoTracks().length > 0 &&
          !liveData.hostCameraOff
      );

  const opponentStream =
    battle && battle.opponentId === currentUser.id
      ? localStream || undefined
      : battle
        ? remoteStreams[battle.opponentId]
        : undefined;
  const opponentHasLiveVideo = Boolean(
    opponentStream &&
      opponentStream.getVideoTracks().length > 0 &&
      (battle?.opponentId !== currentUser.id || !cameraOff)
  );

  // Battle progress bar percentages
  const totalBattleScore = (battle?.hostScore || 0) + (battle?.opponentScore || 0);
  const hostPct =
    totalBattleScore === 0
      ? 50
      : Math.min(88, Math.max(12, Math.round(((battle?.hostScore || 0) / totalBattleScore) * 100)));
  const battleMins = String(Math.floor(battleRemainingSec / 60)).padStart(2, '0');
  const battleSecs = String(battleRemainingSec % 60).padStart(2, '0');

  const candidateUsers = useMemo(() => {
    const q = battleSearch.trim().toLowerCase();
    return users
      .filter((u) => u.id !== currentUser.id && !u.isOfficial && !u.isBanned)
      .filter(
        (u) =>
          !q ||
          u.fullName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const aWatching = liveData.viewerIds?.[a.id] ? 1 : 0;
        const bWatching = liveData.viewerIds?.[b.id] ? 1 : 0;
        return bWatching - aWatching;
      });
  }, [users, currentUser.id, battleSearch, liveData.viewerIds]);

  const invitableGuests = useMemo(() => {
    const q = guestSearch.trim().toLowerCase();
    return users
      .filter((u) => {
        const isWatchingNow =
          Boolean(liveData.viewerIds?.[u.id]) || activePeerIds.includes(u.id);
        return (
          u.id !== currentUser.id &&
          !u.isOfficial &&
          !u.isBanned &&
          !activeGuestsMap[u.id] &&
          isWatchingNow
        );
      })
      .filter(
        (u) =>
          !q ||
          u.fullName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q)
      );
  }, [users, currentUser.id, guestSearch, activeGuestsMap, liveData.viewerIds, activePeerIds]);

  return (
    <div className="fixed inset-0 z-50 bg-black flex items-center justify-center">
      {/* Hidden dedicated audio sinks for every remote broadcaster */}
      {Object.entries(remoteStreams).map(([bId, rStream]) => {
        const guestMuted = activeGuestsMap[bId]?.muted;
        const isHostMuted = bId === stream.hostId && liveData.hostMuted;
        return (
          <RemoteAudioSink
            key={bId}
            stream={rStream}
            muted={Boolean(speakerMuted || guestMuted || isHostMuted)}
            onAutoplayBlocked={() => setAudioBlocked(true)}
          />
        );
      })}

      <div className="relative w-full h-full sm:max-w-[460px] sm:h-[94vh] sm:rounded-3xl overflow-hidden bg-zinc-950 border border-zinc-800 select-none flex flex-col">
        {/* MAIN LIVE STAGE (Solo / PK Split-Screen / Multi-Guest Stage) */}
        <div className="absolute inset-0">
          {battle ? (
            /* TIKTOK-STYLE PK BATTLE SPLIT SCREEN (50/50) */
            <div className="w-full h-full flex flex-col bg-zinc-950">
              <div className="h-[62%] min-h-[340px] pt-16 grid grid-cols-2 relative">
                {/* Host Side (Right in RTL) */}
                <div
                  onClick={() => handleFastTapLike('host')}
                  className="relative h-full bg-zinc-900 border-l border-white/15 overflow-hidden cursor-pointer"
                >
                  {hostHasLiveVideo ? (
                    <StreamVideoView
                      stream={hostVideoStream}
                      trackKey={`${mediaRevision}-${hostVideoStream?.getVideoTracks().length || 0}`}
                      mirrored={isHost && !screenSharing && facingMode === 'user'}
                      className={
                        (isHost ? screenSharing : liveData.hostScreenSharing)
                          ? 'w-full h-full object-contain bg-black'
                          : 'w-full h-full object-cover'
                      }
                      muted
                    />
                  ) : sanitizeMediaUrl(liveData.hostCoverImage) ? (
                    <img
                      src={sanitizeMediaUrl(liveData.hostCoverImage)}
                      alt={host?.fullName || 'غلاف البث'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-b from-sky-950/60 via-zinc-900 to-zinc-950 flex flex-col items-center justify-center p-3 text-center">
                      <Avatar src={host?.avatar} name={host?.fullName || 'المضيف'} size="lg" />
                      <p className="text-xs font-bold text-white mt-2 truncate max-w-full">
                        {host?.fullName}
                      </p>
                      {isHost && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void startOrRetryLocalCamera(true);
                          }}
                          className="mt-2 px-3 py-1.5 rounded-lg bg-sky-500 text-white text-[11px] font-bold"
                        >
                          تشغيل الكاميرا
                        </button>
                      )}
                    </div>
                  )}
                  <div className="absolute bottom-2 right-2 left-2 flex items-center justify-between bg-black/55 backdrop-blur-sm px-2 py-1 rounded-lg">
                    <span className="text-[11px] font-bold text-white truncate">
                      @{host?.username}
                    </span>
                    <span className="text-[11px] font-mono-num font-bold text-sky-400">
                      {battle.hostScore}
                    </span>
                  </div>
                </div>

                {/* Opponent Side (Left in RTL) */}
                <div
                  onClick={() => handleFastTapLike('opponent')}
                  className="relative h-full bg-zinc-900 overflow-hidden cursor-pointer"
                >
                  {opponentHasLiveVideo ? (
                    <StreamVideoView
                      stream={opponentStream}
                      trackKey={`${mediaRevision}-${opponentStream?.getVideoTracks().length || 0}`}
                      mirrored={isBattleOpponent && facingMode === 'user'}
                      muted
                    />
                  ) : sanitizeMediaUrl(battle.opponentCoverImage) ? (
                    <img
                      src={sanitizeMediaUrl(battle.opponentCoverImage)}
                      alt={battle.opponentName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-b from-rose-950/60 via-zinc-900 to-zinc-950 flex flex-col items-center justify-center p-3 text-center">
                      <Avatar
                        src={battle.opponentAvatar}
                        name={battle.opponentName}
                        size="lg"
                      />
                      <p className="text-xs font-bold text-white mt-2 truncate max-w-full">
                        {battle.opponentName}
                      </p>
                      <p className="text-[10px] text-zinc-400 mt-0.5">
                        {isBattleOpponent ? 'اضغط لتشغيل الكاميرا' : 'بانتظار الكاميرا'}
                      </p>
                      {isBattleOpponent && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void startOrRetryLocalCamera(true);
                          }}
                          className="mt-2 px-3 py-1.5 rounded-lg bg-rose-500 text-white text-[11px] font-bold"
                        >
                          تشغيل الكاميرا
                        </button>
                      )}
                    </div>
                  )}
                  <div className="absolute bottom-2 right-2 left-2 flex items-center justify-between bg-black/55 backdrop-blur-sm px-2 py-1 rounded-lg">
                    <span className="text-[11px] font-bold text-white truncate">
                      @{battle.opponentUsername}
                    </span>
                    <span className="text-[11px] font-mono-num font-bold text-rose-400">
                      {battle.opponentScore}
                    </span>
                  </div>
                </div>

                {/* PK Score Progress Bar Overlay */}
                <div className="absolute top-[60px] inset-x-3 z-20 pointer-events-none">
                  <div className="h-6 rounded-lg overflow-hidden bg-zinc-900 border border-white/20 flex relative shadow-lg">
                    <div
                      className="h-full bg-gradient-to-l from-sky-500 to-blue-600 transition-all duration-300 flex items-center justify-start px-2"
                      style={{ width: `${hostPct}%` }}
                    >
                      <span className="text-[11px] font-mono-num font-bold text-white">
                        {battle.hostScore}
                      </span>
                    </div>
                    <div className="flex-1 h-full bg-gradient-to-r from-rose-500 to-pink-600 flex items-center justify-end px-2">
                      <span className="text-[11px] font-mono-num font-bold text-white">
                        {battle.opponentScore}
                      </span>
                    </div>
                    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 px-2 py-0.5 rounded bg-black/85 border border-amber-400/50 text-[10px] font-mono-num font-bold text-amber-300 whitespace-nowrap">
                      {isBattleFinished
                        ? 'انتهت الجولة'
                        : `PK · ${battleMins}:${battleSecs}`}
                    </div>
                  </div>
                </div>
              </div>

              {/* Battle Winner Banner / Lower Ambient */}
              <div className="flex-1 bg-gradient-to-b from-zinc-950 via-black to-black relative">
                {isBattleFinished && (
                  <div className="mx-3 mt-3 p-3 rounded-2xl bg-gradient-to-l from-amber-500/20 via-zinc-900 to-rose-500/20 border border-amber-400/40 flex items-center justify-between gap-2 relative z-30">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-amber-300">
                        {battle.winnerId === 'draw'
                          ? 'انتهت الجولة بالتعادل!'
                          : battle.winnerId === battle.hostId
                            ? `الفائز: ${host?.fullName || 'المضيف'}`
                            : `الفائز: ${battle.opponentName}`}
                      </p>
                      <p className="text-[11px] text-zinc-400 font-mono-num">
                        {battle.hostScore} - {battle.opponentScore} نقطة
                      </p>
                    </div>
                    {isHost && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={handleRematchBattle}
                          className="px-2.5 py-1.5 rounded-lg bg-[#0095F6] text-white text-[11px] font-bold"
                        >
                          جولة جديدة
                        </button>
                        <button
                          type="button"
                          onClick={handleEndBattle}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-800 text-zinc-200 text-[11px] font-semibold"
                        >
                          إنهاء
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* STANDARD FULL-SCREEN HOST CAMERA + MULTI-GUEST GRID */
            <div onClick={() => handleFastTapLike()} className="w-full h-full cursor-pointer relative">
              {hostHasLiveVideo ? (
                <StreamVideoView
                  stream={hostVideoStream}
                  trackKey={`${mediaRevision}-${hostVideoStream?.getVideoTracks().length || 0}`}
                  mirrored={isHost && !screenSharing && facingMode === 'user'}
                  className={
                    (isHost ? screenSharing : liveData.hostScreenSharing)
                      ? 'w-full h-full object-contain bg-black'
                      : 'w-full h-full object-cover'
                  }
                  muted
                />
              ) : sanitizeMediaUrl(liveData.hostCoverImage) ? (
                <div className="relative w-full h-full">
                  <img
                    src={sanitizeMediaUrl(liveData.hostCoverImage)}
                    alt={liveData.title || 'صورة البث'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/75" />
                  {isHost && (
                    <div className="absolute bottom-24 right-4 z-20 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          coverInputRef.current?.click();
                        }}
                        disabled={uploadingCover}
                        className="px-3 py-1.5 rounded-xl bg-black/70 hover:bg-black/85 border border-white/20 text-white text-[11px] font-bold"
                      >
                        {uploadingCover ? 'جاري الرفع...' : 'تغيير الصورة'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleClearCoverImage();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-white text-[11px] font-bold"
                      >
                        إزالة
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="w-full h-full bg-gradient-to-b from-zinc-900 via-black to-zinc-950 flex flex-col items-center justify-center px-6 text-center">
                  <Avatar src={host?.avatar} name={host?.fullName || 'المضيف'} size="xl" />
                  <p className="text-sm font-bold text-white mt-3">{liveData.title}</p>
                  <p className="text-xs text-zinc-400 mt-1.5 max-w-xs leading-relaxed">
                    {isHost
                      ? mediaNotice || 'الكاميرا متوقفة حالياً — يمكنك تشغيل الكاميرا أو رفع صورة بديلة'
                      : liveData.hostCameraOff
                        ? 'أوقف المضيف الكاميرا مؤقتاً · البث الصوتي مستمر'
                        : 'جاري تحميل كاميرا البث المباشر...'}
                  </p>
                  {isHost && (
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void startOrRetryLocalCamera(true);
                        }}
                        className="px-4 py-2.5 rounded-xl bg-[#0095F6] hover:bg-sky-500 text-white text-xs font-bold shadow-lg"
                      >
                        تشغيل الكاميرا الآن
                      </button>
                      <button
                        type="button"
                        disabled={uploadingCover}
                        onClick={(e) => {
                          e.stopPropagation();
                          coverInputRef.current?.click();
                        }}
                        className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-white text-xs font-bold flex items-center gap-1.5"
                      >
                        <ImageIcon className="w-4 h-4" />
                        <span>{uploadingCover ? 'جاري الرفع...' : 'رفع صورة بديلة'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* TikTok-Style Multi-Guest Boxes ("الكيستات") */}
              {activeGuestsList.length > 0 && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-20 left-3 z-20 flex flex-col gap-2 w-28 sm:w-32 max-h-[52%] overflow-y-auto no-scrollbar"
                >
                  {activeGuestsList.map((guest) => {
                    const isSelfGuest = guest.userId === currentUser.id;
                    const gStream = isSelfGuest
                      ? localStream || undefined
                      : remoteStreams[guest.userId];
                    const hasVideo =
                      !guest.cameraOff &&
                      Boolean(gStream && gStream.getVideoTracks().length > 0) &&
                      (!isSelfGuest || !cameraOff);

                    return (
                      <div
                        key={guest.userId}
                        className="relative w-full aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-900/95 border border-white/20 shadow-xl"
                      >
                        {hasVideo ? (
                          <StreamVideoView
                            stream={gStream}
                            trackKey={`${mediaRevision}-${gStream?.getVideoTracks().length || 0}`}
                            mirrored={isSelfGuest && !screenSharing && facingMode === 'user'}
                            className={
                              (isSelfGuest ? screenSharing : guest.screenSharing)
                                ? 'w-full h-full object-contain bg-black'
                                : 'w-full h-full object-cover'
                            }
                            muted
                          />
                        ) : sanitizeMediaUrl(guest.coverImage) ? (
                          <img
                            src={sanitizeMediaUrl(guest.coverImage)}
                            alt={guest.fullName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center p-2 bg-gradient-to-b from-zinc-800 to-zinc-950 text-center">
                            <Avatar src={guest.avatar} name={guest.fullName} size="md" />
                            <span className="text-[10px] text-emerald-400 mt-1.5 font-semibold">
                              {guest.muted ? 'مايك مكتوم' : 'متصل صوتياً'}
                            </span>
                          </div>
                        )}

                        <div className="absolute inset-x-0 bottom-0 px-2 py-1 bg-gradient-to-t from-black/90 to-transparent flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold text-white truncate">
                            {guest.fullName}
                          </span>
                          {guest.muted && (
                            <span className="text-[9px] text-rose-400 font-bold shrink-0">
                              مكتوم
                            </span>
                          )}
                        </div>

                        {(isHost || isSelfGuest) && (
                          <button
                            type="button"
                            onClick={() => handleRemoveGuest(guest.userId)}
                            aria-label="إنزال الكيست"
                            className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center"
                          >
                            <CloseIcon className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top Bar */}
        <div className="relative z-20 p-3.5 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/40 to-transparent">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar src={host?.avatar} name={host?.fullName || 'فلوستا'} size="sm" />
            <div className="min-w-0">
              <UserNameBadge
                name={host?.fullName || 'بث مباشر'}
                verified={host?.verified}
                className="text-xs font-bold text-white"
              />
              <p className="text-[11px] text-zinc-300 font-mono-num truncate">
                مباشر · {liveData.viewersCount || 1} مشاهد · {liveData.likesCount || 0} إعجاب
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleMic}
              aria-label={
                isPublishing
                  ? micMuted
                    ? 'فتح المايك'
                    : 'كتم المايك'
                  : speakerMuted
                    ? 'تشغيل الصوت'
                    : 'كتم الصوت'
              }
              className={`relative w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                (isPublishing ? micMuted : speakerMuted)
                  ? 'bg-rose-600 border-rose-400 text-white'
                  : 'bg-black/55 border-white/15 text-white hover:bg-black/75'
              }`}
            >
              <MicIcon className="w-4 h-4" />
              {(isPublishing ? micMuted : speakerMuted) && (
                <span className="absolute w-6 h-[2px] bg-white rotate-45 rounded-full pointer-events-none" />
              )}
            </button>

            {isPublishing && (
              <>
                <button
                  type="button"
                  onClick={handleToggleCamera}
                  aria-label={cameraOff ? 'تشغيل الكاميرا' : 'إيقاف الكاميرا'}
                  className={`relative w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                    cameraOff || !cameraReady
                      ? 'bg-zinc-800 border-zinc-600 text-zinc-300'
                      : 'bg-black/55 border-white/15 text-white hover:bg-black/75'
                  }`}
                >
                  <VideoCallIcon className="w-4 h-4" />
                  {(cameraOff || !cameraReady) && (
                    <span className="absolute w-6 h-[2px] bg-rose-400 rotate-45 rounded-full pointer-events-none" />
                  )}
                </button>

                {cameraReady && !cameraOff && !screenSharing && (
                  <button
                    type="button"
                    onClick={handleFlipCamera}
                    aria-label="تبديل الكاميرا"
                    className="w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white flex items-center justify-center transition-colors"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-4 h-4">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h3l2-2h6l2 2h3a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V9a2 2 0 012-2z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 13a2.5 2.5 0 014.3-1.7M14.5 13a2.5 2.5 0 01-4.3 1.7" />
                    </svg>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleToggleScreenShare()}
                  aria-label={screenSharing ? 'إيقاف مشاركة الشاشة' : 'مشاركة الشاشة'}
                  title={screenSharing ? 'إيقاف مشاركة الشاشة' : 'مشاركة الشاشة'}
                  className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                    screenSharing
                      ? 'bg-emerald-500 border-emerald-400 text-white'
                      : 'bg-black/55 hover:bg-black/75 border-white/15 text-white'
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-4 h-4">
                    <rect x="2.5" y="4" width="19" height="13" rx="2.5" />
                    <path strokeLinecap="round" d="M8 20h8M12 17v3" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 13V8.5m0 0-2 2m2-2 2 2" />
                  </svg>
                </button>

                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={uploadingCover}
                  aria-label="رفع صورة بديلة"
                  className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                    (isHost && liveData.hostCoverImage) ||
                    (isBattleOpponent && battle?.opponentCoverImage) ||
                    myActiveGuest?.coverImage
                      ? 'bg-[#0095F6] border-sky-400 text-white'
                      : 'bg-black/55 hover:bg-black/75 border-white/15 text-white'
                  }`}
                >
                  <ImageIcon className="w-4 h-4" />
                </button>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={handleUploadCoverImage}
                />
              </>
            )}

            <button
              type="button"
              onClick={handleEndOrLeave}
              className="px-3 h-9 rounded-full bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center justify-center"
            >
              {isHost ? 'إنهاء' : <CloseIcon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Audio Autoplay Unlock Prompt for Viewers */}
        {audioBlocked && (
          <div className="relative z-30 flex justify-center mt-1">
            <button
              type="button"
              onClick={() => {
                setAudioBlocked(false);
                document.querySelectorAll('audio').forEach((a) => {
                  a.play().catch(() => undefined);
                });
              }}
              className="px-4 py-1.5 rounded-full bg-emerald-500 text-white text-xs font-bold shadow-lg"
            >
              اضغط لتشغيل صوت البث
            </button>
          </div>
        )}

        {/* Celebratory Gift Banner */}
        {activeGiftBanner && (
          <div className="absolute top-28 inset-x-4 z-30 animate-gift-banner pointer-events-none">
            <div className="p-3.5 rounded-2xl bg-gradient-to-l from-amber-500/95 via-amber-600/95 to-rose-600/95 border border-amber-300/40 shadow-2xl flex items-center justify-between text-white">
              <div className="flex items-center gap-2.5">
                <GiftBoxIcon className="w-6 h-6" />
                <div>
                  <p className="text-xs font-bold">{activeGiftBanner.senderName}</p>
                  <p className="text-[11px]">
                    أرسل {activeGiftBanner.giftName}
                    {activeGiftBanner.targetName ? ` إلى ${activeGiftBanner.targetName}` : ''}
                  </p>
                </div>
              </div>
              <span className="text-sm font-bold font-mono-num">+{activeGiftBanner.coins}</span>
            </div>
          </div>
        )}

        {/* Flying Hearts Layer */}
        <div className="absolute bottom-24 left-6 z-20 pointer-events-none w-16 h-80">
          {hearts.map((h) => (
            <div
              key={h.id}
              className="absolute bottom-0 animate-float-up"
              style={{ left: `${20 + h.offsetX}px` }}
            >
              <HeartIcon filled className="w-7 h-7" />
            </div>
          ))}
        </div>

        {/* Bottom Comments + Controls */}
        <div className="mt-auto relative z-20 p-3.5 pt-12 bg-gradient-to-t from-black/95 via-black/70 to-transparent space-y-2.5">
          <div className="max-h-40 overflow-y-auto space-y-1.5 no-scrollbar">
            {commentsList.map((c) => (
              <div
                key={c.id}
                className={`px-3 py-1.5 rounded-xl text-xs max-w-[85%] ${
                  c.isGift
                    ? 'bg-amber-500/20 border border-amber-400/35 text-amber-200 font-semibold'
                    : 'bg-black/50 text-zinc-100'
                }`}
              >
                <span className="font-bold text-white ml-1.5">{c.fullName}:</span>
                <span>{c.text}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <form onSubmit={handleSendComment} className="flex-1 flex items-center gap-1.5 min-w-0">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="اكتب تعليقاً..."
                className="flex-1 min-w-0 h-10 px-3.5 rounded-full bg-white/10 border border-white/15 text-xs text-white placeholder:text-zinc-400 focus:outline-none focus:border-white/40"
              />
              {commentText.trim() && (
                <button
                  type="submit"
                  className="w-10 h-10 rounded-full bg-[#0095F6] text-white flex items-center justify-center shrink-0"
                >
                  <SendArrowIcon className="w-4 h-4" />
                </button>
              )}
            </form>

            {/* PK Battle Button (Host) */}
            {isHost && (
              <button
                type="button"
                onClick={() => (battle ? handleEndBattle() : setBattleModalOpen(true))}
                className={`px-3 h-10 rounded-full text-xs font-bold shrink-0 flex items-center gap-1 border transition-colors ${
                  battle
                    ? 'bg-rose-600/90 border-rose-400 text-white'
                    : 'bg-gradient-to-l from-sky-500/25 to-rose-500/25 border-white/25 text-white hover:bg-white/20'
                }`}
              >
                <span>{battle ? 'إنهاء جولة' : 'جولة PK'}</span>
              </button>
            )}

            {/* Guests ("الكيستات") Button */}
            {isHost ? (
              <button
                type="button"
                onClick={() => setGuestsModalOpen(true)}
                className="relative px-3 h-10 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold shrink-0 flex items-center gap-1"
              >
                <span>الكيستات</span>
                {(guestRequestsList.length > 0 || activeGuestsList.length > 0) && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#0095F6] text-[10px] font-mono-num text-white">
                    {guestRequestsList.length > 0
                      ? `+${guestRequestsList.length}`
                      : activeGuestsList.length}
                  </span>
                )}
              </button>
            ) : !isBattleOpponent ? (
              myActiveGuest ? (
                <button
                  type="button"
                  onClick={() => handleRemoveGuest(currentUser.id)}
                  className="px-3 h-10 rounded-full bg-rose-600/85 text-white text-xs font-bold shrink-0"
                >
                  نزول
                </button>
              ) : myPendingGuestReq ? (
                <button
                  type="button"
                  onClick={handleCancelGuestRequest}
                  className="px-3 h-10 rounded-full bg-amber-500/25 border border-amber-400/50 text-amber-200 text-xs font-bold shrink-0"
                >
                  بانتظار القبول
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setGuestJoinSheetOpen(true)}
                  className="px-3 h-10 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-bold shrink-0"
                >
                  كيست
                </button>
              )
            ) : null}

            <button
              type="button"
              onClick={() => handleFastTapLike('host')}
              aria-label="إعجاب سريع"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-rose-400 flex items-center justify-center shrink-0"
            >
              <HeartIcon filled className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setGiftDrawerOpen(true)}
              aria-label="صندوق الهدايا"
              className="w-10 h-10 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0"
            >
              <GiftBoxIcon className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => onShareLive(liveData)}
              aria-label="مشاركة البث"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
            >
              <ShareIcon className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Gifts Drawer */}
        {giftDrawerOpen && (
          <div
            className="absolute inset-0 z-30 bg-black/70 flex items-end"
            onClick={() => setGiftDrawerOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-display font-bold text-white">صندوق الهدايا الافتراضية</h3>
                <div className="flex items-center gap-1 text-xs font-mono-num text-amber-400">
                  <CoinIcon className="w-4 h-4" />
                  <span>{currentUser.coins || 0}</span>
                </div>
              </div>

              {isBattleActive && battle && (
                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-zinc-900 border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setGiftTargetSide('host')}
                    className={`py-2 px-3 rounded-lg text-xs font-bold truncate transition-colors ${
                      giftTargetSide === 'host'
                        ? 'bg-sky-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    دعم {host?.fullName || 'المضيف'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setGiftTargetSide('opponent')}
                    className={`py-2 px-3 rounded-lg text-xs font-bold truncate transition-colors ${
                      giftTargetSide === 'opponent'
                        ? 'bg-rose-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    دعم {battle.opponentName}
                  </button>
                </div>
              )}

              {giftError && <p className="text-xs text-rose-400">{giftError}</p>}

              <div className="grid grid-cols-3 gap-2.5">
                {VIRTUAL_GIFTS.map((gift) => (
                  <button
                    key={gift.id}
                    type="button"
                    onClick={() => handleSendGift(gift)}
                    className="p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 transition-colors"
                  >
                    <GiftBoxIcon className="w-6 h-6 text-amber-400" />
                    <span className="text-xs font-semibold text-white">{gift.name}</span>
                    <span className="text-[11px] font-mono-num text-amber-300">
                      {gift.coins} عملة
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Host PK Battle Setup Sheet */}
        {battleModalOpen && isHost && (
          <div
            className="absolute inset-0 z-40 bg-black/75 flex items-end"
            onClick={() => setBattleModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[82%] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-display font-bold text-white">بدء جولة تحدي (PK Battle)</h3>
                <button
                  type="button"
                  onClick={() => setBattleModalOpen(false)}
                  className="text-zinc-400 hover:text-white"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {([120, 180, 300] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setBattleDuration(sec)}
                    className={`h-9 rounded-xl text-xs font-bold border transition-colors ${
                      battleDuration === sec
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                    }`}
                  >
                    {sec / 60} دقائق
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={battleSearch}
                onChange={(e) => setBattleSearch(e.target.value)}
                placeholder="ابحث عن صديق أو مشاهد للتحدي..."
                className="w-full h-10 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
              />

              <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
                {candidateUsers.length === 0 ? (
                  <p className="text-xs text-zinc-400 text-center py-8">
                    لا يوجد مستخدمون مطابقون حالياً
                  </p>
                ) : (
                  candidateUsers.map((u) => {
                    const watchingNow = Boolean(liveData.viewerIds?.[u.id]);
                    return (
                      <div
                        key={u.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-zinc-900 border border-zinc-800"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar src={u.avatar} name={u.fullName} size="sm" />
                          <div className="min-w-0">
                            <UserNameBadge
                              name={u.fullName}
                              verified={u.verified}
                              className="text-xs font-bold text-white"
                            />
                            <p className="text-[11px] text-zinc-400 truncate" dir="ltr">
                              @{u.username} {watchingNow ? '· في البث الآن' : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleStartBattleWithUser(u, true)}
                          className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shrink-0"
                        >
                          دعوة وبدء
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* Host Multi-Guest ("الكيستات") Management Sheet */}
        {guestsModalOpen && isHost && (
          <div
            className="absolute inset-0 z-40 bg-black/75 flex items-end"
            onClick={() => setGuestsModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[82%] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-4 flex flex-col gap-3.5"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-display font-bold text-white">
                  إدارة الكيستات ({activeGuestsList.length}/4)
                </h3>
                <button
                  type="button"
                  onClick={() => setGuestsModalOpen(false)}
                  className="text-zinc-400 hover:text-white"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-4">
                {guestRequestsList.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-amber-400">
                      طلبات الصعود ({guestRequestsList.length})
                    </p>
                    {guestRequestsList.map((reqItem) => (
                      <div
                        key={reqItem.userId}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-zinc-900 border border-amber-500/30"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar src={reqItem.avatar} name={reqItem.fullName} size="sm" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {reqItem.fullName}
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              @{reqItem.username} ·{' '}
                              {reqItem.wantsVideo ? 'كاميرا ومايك' : 'صوت فقط'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleAcceptGuestRequest(reqItem)}
                            disabled={activeGuestsList.length >= 4}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0095F6] disabled:opacity-40 text-white text-[11px] font-bold"
                          >
                            قبول
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRejectGuestRequest(reqItem.userId)}
                            className="px-2.5 py-1.5 rounded-lg bg-zinc-800 text-zinc-300 text-[11px] font-semibold"
                          >
                            رفض
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {activeGuestsList.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-emerald-400">الكيستات على البث</p>
                    {activeGuestsList.map((g) => (
                      <div
                        key={g.userId}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-zinc-900 border border-zinc-800"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar src={g.avatar} name={g.fullName} size="sm" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{g.fullName}</p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              @{g.username} · {g.muted ? 'مكتوم' : 'يتحدث'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleGuestMuteByHost(g)}
                            className="px-2.5 py-1.5 rounded-lg bg-zinc-800 text-zinc-200 text-[11px] font-semibold"
                          >
                            {g.muted ? 'فك الكتم' : 'كتم'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveGuest(g.userId)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600/80 text-white text-[11px] font-bold"
                          >
                            إنزال
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-bold text-zinc-300">
                    مشاهدو البث المباشر ({invitableGuests.length})
                  </p>
                  <input
                    type="text"
                    value={guestSearch}
                    onChange={(e) => setGuestSearch(e.target.value)}
                    placeholder="ابحث ضمن مشاهدي البث..."
                    className="w-full h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                  />
                  {invitableGuests.length === 0 ? (
                    <p className="text-xs text-zinc-500 text-center py-5">
                      لا يوجد مشاهدون آخرون داخل البث حالياً.
                    </p>
                  ) : (
                    invitableGuests.map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-xl bg-zinc-900/70 border border-zinc-800/80"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar src={u.avatar} name={u.fullName} size="xs" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {u.fullName}
                            </p>
                            <p className="text-[10px] text-emerald-400 truncate" dir="ltr">
                              @{u.username} · يشاهد الآن
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={activeGuestsList.length >= 4}
                          onClick={() => handleDirectInviteGuest(u)}
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-[11px] font-bold shrink-0"
                        >
                          إضافة
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Viewer Request-to-Join-Guest Sheet */}
        {guestJoinSheetOpen && !isHost && (
          <div
            className="absolute inset-0 z-40 bg-black/75 flex items-end"
            onClick={() => setGuestJoinSheetOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-display font-bold text-white">طلب الصعود كـ كيست</h3>
                <button
                  type="button"
                  onClick={() => setGuestJoinSheetOpen(false)}
                  className="text-zinc-400 hover:text-white"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-zinc-400">
                اختر طريقة ظهورك في مقاعد الكيست عند قبول المضيف لطلبك:
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleRequestGuest(true)}
                  className="h-12 rounded-2xl bg-[#0095F6] hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-2"
                >
                  <VideoCallIcon className="w-4 h-4" />
                  <span>كاميرا ومايك</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRequestGuest(false)}
                  className="h-12 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white text-xs font-bold flex items-center justify-center gap-2"
                >
                  <MicIcon className="w-4 h-4" />
                  <span>صوت فقط</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
