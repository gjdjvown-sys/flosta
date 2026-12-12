import React, { useEffect, useRef, useState } from 'react';
import { db, onValue, push, ref, set, update } from '../lib/firebase';
import { CallSession, FlostaUser } from '../types';
import { Avatar } from './Avatar';
import { CloseIcon, MicIcon, PhoneIcon, VideoCallIcon } from './Icons';

interface CallModalProps {
  call: CallSession;
  currentUser: FlostaUser;
  users: FlostaUser[];
  usersMap: Record<string, FlostaUser>;
  onClose: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 4,
};

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export const CallModal: React.FC<CallModalProps> = ({
  call,
  currentUser,
  users,
  usersMap,
  onClose,
}) => {
  const [liveCall, setLiveCall] = useState<CallSession>(call);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(call.mode === 'audio');
  const [screenSharing, setScreenSharing] = useState(false);
  const [screenError, setScreenError] = useState('');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [addOpen, setAddOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [hasRemoteAudio, setHasRemoteAudio] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [mediaPermissionDenied, setMediaPermissionDenied] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteStreamRef = useRef<MediaStream>(new MediaStream());
  const remoteAudioStreamRef = useRef<MediaStream>(new MediaStream());
  const streamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraBeforeScreenRef = useRef<boolean>(call.mode === 'video');
  const handledRenegIdRef = useRef<string>('');
  const appliedRenegAnswerIdRef = useRef<string>('');
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const elapsedRef = useRef<number>(0);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const isCaller = call.callerId === currentUser.id;

  const tryPlayRemoteAudio = async () => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = false;
    audioEl.volume = 1;
    try {
      await audioEl.play();
      setAudioBlocked(false);
    } catch {
      setAudioBlocked(true);
    }
  };

  useEffect(() => {
    const unsub = onValue(ref(db, `calls/${call.id}`), (snap) => {
      const val = snap.val() as CallSession | null;
      if (!val || val.status === 'ended') {
        screenStreamRef.current?.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
        streamRef.current?.getTracks().forEach((t) => t.stop());
        pcRef.current?.close();
        onCloseRef.current();
        return;
      }
      setLiveCall(val);
    });
    return () => unsub();
  }, [call.id]);

  useEffect(() => {
    if (liveCall.status !== 'connected') return;
    const timer = window.setInterval(() => {
      setElapsed((e) => {
        elapsedRef.current = e + 1;
        return e + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [liveCall.status]);

  // Real WebRTC Audio/Video Peer Connection over Firebase RTDB Signaling
  useEffect(() => {
    let mounted = true;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    const remoteStream = new MediaStream();
    const remoteAudioStream = new MediaStream();
    remoteStreamRef.current = remoteStream;
    remoteAudioStreamRef.current = remoteAudioStream;

    const attachRemoteTrack = (track: MediaStreamTrack) => {
      if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
        remoteStream.addTrack(track);
      }
      if (track.kind === 'audio') {
        if (!remoteAudioStream.getTracks().some((t) => t.id === track.id)) {
          remoteAudioStream.addTrack(track);
        }
        setHasRemoteAudio(true);
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteAudioStream;
          void tryPlayRemoteAudio();
        }
      }
      if (track.kind === 'video') {
        setHasRemoteVideo(true);
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = remoteStream;
          remoteVideoRef.current.play().catch(() => undefined);
        }
      }
    };

    pc.ontrack = (event) => {
      if (event.streams && event.streams.length > 0) {
        event.streams[0].getTracks().forEach(attachRemoteTrack);
      }
      if (event.track) {
        attachRemoteTrack(event.track);
      }
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate) return;
      const candPath = isCaller ? 'callerCandidates' : 'calleeCandidates';
      const cRef = push(ref(db, `calls/${call.id}/webrtc/${candPath}`));
      set(cRef, JSON.stringify(event.candidate.toJSON())).catch(() => undefined);
    };

    const acquireMedia = async (): Promise<MediaStream | null> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: call.mode === 'video' ? { facingMode: 'user' } : false,
        });
      } catch {
        // Fallback to audio-only if camera permission/hardware fails during video call
        if (call.mode === 'video') {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: AUDIO_CONSTRAINTS,
              video: false,
            });
            if (mounted) setCameraOff(true);
            return audioOnly;
          } catch {
            return null;
          }
        }
        return null;
      }
    };

    // Always resolve local audio/video acquisition BEFORE creating Offer OR Answer
    const mediaReadyPromise = (async () => {
      const stream = await acquireMedia();
      if (!mounted) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      if (!stream) {
        setMediaPermissionDenied(true);
        return;
      }
      streamRef.current = stream;
      const activeVideoSettings = stream.getVideoTracks()[0]?.getSettings?.();
      if (activeVideoSettings?.facingMode === 'environment') {
        setFacingMode('environment');
      }
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => undefined);
      }
      stream.getTracks().forEach((track) => {
        if (!pc.getSenders().some((s) => s.track?.id === track.id)) {
          pc.addTrack(track, stream);
        }
      });
    })();

    const isClosed = () => (pc.signalingState as string) === 'closed';

    const startCallerOffer = async () => {
      await mediaReadyPromise;
      if (!mounted || !isCaller || isClosed()) return;
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: call.mode === 'video',
        });
        await pc.setLocalDescription(offer);
        await update(ref(db, `calls/${call.id}/webrtc`), {
          offer: JSON.stringify(offer),
        });
      } catch {
        // Ignore SDP creation error if peer already closed
      }
    };

    void startCallerOffer();

    const appliedCandidateKeys = new Set<string>();
    const pendingRemoteCandidates: RTCIceCandidateInit[] = [];
    let signalQueue = Promise.resolve();

    const flushPendingCandidates = async () => {
      if (!pc.currentRemoteDescription || isClosed()) return;
      while (pendingRemoteCandidates.length > 0) {
        const cand = pendingRemoteCandidates.shift();
        if (!cand) continue;
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
      }
    };

    const unsubWebrtc = onValue(ref(db, `calls/${call.id}/webrtc`), (snap) => {
      const data = snap.val() as CallSession['webrtc'] | null;
      if (!data) return;

      signalQueue = signalQueue
        .then(async () => {
          if (!mounted || isClosed()) return;

          if (!isCaller && data.offer && !pc.currentRemoteDescription) {
            await mediaReadyPromise;
            if (!mounted || isClosed() || pc.currentRemoteDescription) return;
            const offerDesc = JSON.parse(data.offer) as RTCSessionDescriptionInit;
            await pc.setRemoteDescription(new RTCSessionDescription(offerDesc));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await update(ref(db, `calls/${call.id}/webrtc`), {
              answer: JSON.stringify(answer),
            });
            await flushPendingCandidates();
          }

          if (isCaller && data.answer && !pc.currentRemoteDescription) {
            const answerDesc = JSON.parse(data.answer) as RTCSessionDescriptionInit;
            await pc.setRemoteDescription(new RTCSessionDescription(answerDesc));
            await flushPendingCandidates();
          }

          const remoteCandMap = isCaller ? data.calleeCandidates : data.callerCandidates;
          if (remoteCandMap) {
            for (const [key, raw] of Object.entries(remoteCandMap)) {
              if (appliedCandidateKeys.has(key)) continue;
              appliedCandidateKeys.add(key);
              try {
                const cand = JSON.parse(raw) as RTCIceCandidateInit;
                if (pc.currentRemoteDescription) {
                  await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
                } else {
                  pendingRemoteCandidates.push(cand);
                }
              } catch {
                // Ignore malformed ICE candidate
              }
            }
          }

          if (data.renegotiate) {
            const { id: renegId, from, offer, answer } = data.renegotiate;
            if (from !== currentUser.id && offer && handledRenegIdRef.current !== renegId) {
              handledRenegIdRef.current = renegId;
              const offerDesc = JSON.parse(offer) as RTCSessionDescriptionInit;
              await pc.setRemoteDescription(new RTCSessionDescription(offerDesc));
              const ans = await pc.createAnswer();
              await pc.setLocalDescription(ans);
              await update(ref(db, `calls/${call.id}/webrtc/renegotiate`), {
                answer: JSON.stringify(ans),
              });
              await flushPendingCandidates();
            } else if (
              from === currentUser.id &&
              answer &&
              appliedRenegAnswerIdRef.current !== renegId
            ) {
              appliedRenegAnswerIdRef.current = renegId;
              const ansDesc = JSON.parse(answer) as RTCSessionDescriptionInit;
              await pc.setRemoteDescription(new RTCSessionDescription(ansDesc));
              await flushPendingCandidates();
            }
          }
        })
        .catch(() => undefined);
    });

    return () => {
      mounted = false;
      unsubWebrtc();
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = null;
      }
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = null;
      }
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      pc.close();
    };
  }, [call.id, call.mode, isCaller, currentUser.id]);

  const toggleMute = async () => {
    const next = !muted;
    setMuted(next);
    streamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    await update(ref(db, `calls/${call.id}/participants/${currentUser.id}`), {
      muted: next,
    });
  };

  const renegotiatePeer = async () => {
    const pc = pcRef.current;
    if (!pc || (pc.signalingState as string) === 'closed') return;
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const renegId = `${currentUser.id}_${Date.now()}`;
      await update(ref(db, `calls/${call.id}/webrtc`), {
        renegotiate: {
          id: renegId,
          from: currentUser.id,
          offer: JSON.stringify(offer),
        },
      });
    } catch {
      // Ignore transient renegotiation errors
    }
  };

  useEffect(() => {
    if (!localVideoRef.current) return;
    if (screenSharing && screenStreamRef.current) {
      localVideoRef.current.srcObject = screenStreamRef.current;
      localVideoRef.current.play().catch(() => undefined);
      return;
    }
    if (!cameraOff && streamRef.current) {
      localVideoRef.current.srcObject = streamRef.current;
      localVideoRef.current.play().catch(() => undefined);
    }
  }, [cameraOff, facingMode, screenSharing]);

  const stopScreenShare = async () => {
    screenStreamRef.current?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    screenStreamRef.current = null;
    setScreenSharing(false);

    const pc = pcRef.current;
    const videoSender =
      pc?.getSenders().find((s) => s.track?.kind === 'video') ||
      pc?.getTransceivers().find((t) => t.receiver?.track?.kind === 'video')?.sender;

    const wantCam = cameraBeforeScreenRef.current;
    if (wantCam) {
      let camTrack = streamRef.current?.getVideoTracks().find((t) => t.readyState === 'live');
      if (!camTrack) {
        try {
          const camStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode },
            audio: false,
          });
          camTrack = camStream.getVideoTracks()[0];
          if (camTrack && streamRef.current) {
            streamRef.current.addTrack(camTrack);
          } else if (camTrack) {
            streamRef.current = camStream;
          }
        } catch {
          camTrack = undefined;
        }
      }
      if (camTrack) {
        camTrack.enabled = true;
        if (videoSender) {
          await videoSender.replaceTrack(camTrack).catch(() => undefined);
        } else if (pc && streamRef.current) {
          pc.addTrack(camTrack, streamRef.current);
          await renegotiatePeer();
        }
        setCameraOff(false);
        await update(ref(db, `calls/${call.id}/participants/${currentUser.id}`), {
          screenSharing: false,
          cameraOff: false,
        }).catch(() => undefined);
        return;
      }
    }

    if (videoSender) {
      await videoSender.replaceTrack(null).catch(() => undefined);
    }
    setCameraOff(true);
    await update(ref(db, `calls/${call.id}/participants/${currentUser.id}`), {
      screenSharing: false,
      cameraOff: true,
    }).catch(() => undefined);
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      await stopScreenShare();
      return;
    }

    setScreenError('');
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('متصفح هذا الجهاز لا يدعم مشاركة الشاشة مباشرة.');
      return;
    }

    let displayStream: MediaStream | null = null;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: true,
      });
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        return;
      }
      try {
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
      } catch {
        setScreenError('تعذر بدء مشاركة الشاشة، يرجى السماح بالإذن والمحاولة مرة أخرى.');
        return;
      }
    }

    const screenTrack = displayStream.getVideoTracks()[0];
    if (!screenTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      return;
    }

    cameraBeforeScreenRef.current = !cameraOff;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = displayStream;

    screenTrack.onended = () => {
      void stopScreenShare();
    };

    const pc = pcRef.current;
    if (pc && (pc.signalingState as string) !== 'closed') {
      const videoSender =
        pc.getSenders().find((s) => s.track?.kind === 'video') ||
        pc.getTransceivers().find((t) => t.receiver?.track?.kind === 'video')?.sender;
      if (videoSender) {
        await videoSender.replaceTrack(screenTrack).catch(() => undefined);
      } else {
        pc.addTrack(screenTrack, displayStream);
        await renegotiatePeer();
      }
    }

    setScreenSharing(true);
    setCameraOff(false);
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = displayStream;
      localVideoRef.current.play().catch(() => undefined);
    }

    await update(ref(db, `calls/${call.id}/participants/${currentUser.id}`), {
      screenSharing: true,
      cameraOff: false,
    }).catch(() => undefined);
  };

  const toggleCamera = async () => {
    if (screenSharing) {
      await stopScreenShare();
      return;
    }
    const next = !cameraOff;
    const pc = pcRef.current;
    if (!next && (!streamRef.current || streamRef.current.getVideoTracks().every((t) => t.readyState !== 'live'))) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
          audio: false,
        });
        const camTrack = camStream.getVideoTracks()[0];
        if (camTrack) {
          if (!streamRef.current) {
            streamRef.current = camStream;
          } else {
            streamRef.current.getVideoTracks().forEach((t) => {
              t.stop();
              streamRef.current?.removeTrack(t);
            });
            streamRef.current.addTrack(camTrack);
          }
          const videoSender =
            pc?.getSenders().find((s) => s.track?.kind === 'video') ||
            pc?.getTransceivers().find((t) => t.receiver?.track?.kind === 'video')?.sender;
          if (videoSender) {
            await videoSender.replaceTrack(camTrack).catch(() => undefined);
          } else if (pc && streamRef.current) {
            pc.addTrack(camTrack, streamRef.current);
            await renegotiatePeer();
          }
        }
      } catch {
        return;
      }
    }
    setCameraOff(next);
    streamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    await update(ref(db, `calls/${call.id}/participants/${currentUser.id}`), {
      cameraOff: next,
    });
  };

  const switchCamera = async () => {
    if (screenSharing) return;
    const nextMode: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode },
        audio: false,
      });
      const nextTrack = nextStream.getVideoTracks()[0];
      if (!nextTrack) return;

      const currentStream = streamRef.current;
      if (currentStream) {
        currentStream.getVideoTracks().forEach((t) => {
          t.stop();
          currentStream.removeTrack(t);
        });
        nextTrack.enabled = !cameraOff;
        currentStream.addTrack(nextTrack);
      } else {
        streamRef.current = nextStream;
      }

      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(nextTrack).catch(() => undefined);
      }

      setFacingMode(nextMode);
      if (localVideoRef.current && streamRef.current) {
        localVideoRef.current.srcObject = streamRef.current;
      }
    } catch {
      // Ignore if device only has one camera
    }
  };

  const addThirdParticipant = async (user: FlostaUser) => {
    await update(ref(db, `calls/${call.id}/participants/${user.id}`), {
      name: user.fullName,
      muted: false,
      cameraOff: true,
    });
    setAddOpen(false);
  };

  const endCall = async () => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    pcRef.current?.close();

    const durationSec = elapsedRef.current;
    const logStatus = liveCall.status === 'connected' ? 'answered' : 'missed';
    const logEntry = {
      id: call.id,
      callerId: call.callerId,
      calleeId: call.calleeId,
      mode: call.mode,
      status: logStatus,
      durationSec,
      createdAt: call.createdAt,
    };

    await Promise.all([
      update(ref(db, `calls/${call.id}`), { status: 'ended' }),
      set(ref(db, `callLogs/${call.callerId}/${call.id}`), logEntry),
      set(ref(db, `callLogs/${call.calleeId}/${call.id}`), logEntry),
    ]);

    onClose();
  };

  const participantEntries = Object.entries(liveCall.participants || {});
  const primaryOtherId =
    liveCall.callerId === currentUser.id ? liveCall.calleeId : liveCall.callerId;
  const primaryOther = usersMap[primaryOtherId];
  const isRemoteScreenSharing = Boolean(
    primaryOtherId && liveCall.participants?.[primaryOtherId]?.screenSharing
  );
  const showRemoteVideoSurface = hasRemoteVideo && (call.mode === 'video' || isRemoteScreenSharing);

  const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const secs = String(elapsed % 60).padStart(2, '0');

  const invitableUsers = users.filter(
    (u) => !u.isOfficial && !liveCall.participants?.[u.id]
  );

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950 flex flex-col justify-between">
      {/* Dedicated Remote Audio Element (prevents browser muting hidden video tags) */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Remote Video Stream & Local PiP */}
      <div className="absolute inset-0 overflow-hidden bg-gradient-to-b from-zinc-900 via-black to-zinc-950">
        <video
          ref={remoteVideoRef}
          autoPlay
          muted
          playsInline
          className={`w-full h-full ${
            isRemoteScreenSharing ? 'object-contain bg-black' : 'object-cover'
          } ${showRemoteVideoSurface ? 'opacity-100' : 'opacity-0'}`}
        />
        {(!cameraOff || screenSharing) && (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`absolute top-24 left-4 z-20 rounded-2xl border border-white/25 shadow-2xl bg-black ${
              screenSharing
                ? 'w-36 h-24 object-contain'
                : `w-28 h-40 object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`
            }`}
          />
        )}
      </div>

      {/* Top Call Status */}
      <div className="relative z-10 pt-8 sm:pt-10 px-6 text-center space-y-2 bg-gradient-to-b from-black/75 via-black/35 to-transparent pb-4">
        <p className="text-xs text-zinc-300">
          {isRemoteScreenSharing
            ? `يشارك ${primaryOther?.fullName || 'الطرف الآخر'} شاشته الآن`
            : screenSharing
            ? 'أنت تشارك شاشتك مع الطرف الآخر'
            : liveCall.mode === 'video'
            ? 'مكالمة فيديو مباشرة'
            : 'مكالمة صوتية فائقة النقاء'}
        </p>
        <h2 className="text-xl font-display font-bold text-white">
          {primaryOther?.fullName || 'مكالمة فلوستا'}
        </h2>
        <p className="text-sm font-mono-num text-emerald-400">
          {liveCall.status === 'ringing'
            ? 'جاري الاتصال...'
            : hasRemoteAudio
              ? `${mins}:${secs}`
              : `${mins}:${secs} · جاري ربط الصوت`}
        </p>

        {screenSharing && (
          <div className="mx-auto mt-2 inline-flex items-center gap-3 px-4 py-2 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-xs text-emerald-100 backdrop-blur-md">
            <span className="font-semibold">مشاركة الشاشة قيد التشغيل</span>
            <button
              type="button"
              onClick={() => void stopScreenShare()}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold"
            >
              إيقاف
            </button>
          </div>
        )}

        {screenError && (
          <p className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/30 rounded-xl px-3 py-1.5 inline-block">
            {screenError}
          </p>
        )}

        {audioBlocked && (
          <button
            type="button"
            onClick={() => void tryPlayRemoteAudio()}
            className="mx-auto mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-500 text-white text-xs font-bold shadow-lg"
          >
            اضغط لتشغيل صوت المكالمة
          </button>
        )}

        {mediaPermissionDenied && (
          <p className="text-[11px] text-amber-400">
            يرجى السماح بالوصول إلى الميكروفون من إعدادات المتصفح ليتمكن الطرف الآخر من سماعك.
          </p>
        )}
      </div>

      {/* Participants Center Stage (hidden during active remote video/screen share for clean full view) */}
      {!showRemoteVideoSurface && (
        <div className="relative z-10 flex flex-wrap items-center justify-center gap-6 px-6">
          {participantEntries.map(([uid, info]) => {
            const u = usersMap[uid];
            return (
              <div key={uid} className="flex flex-col items-center gap-2">
                <div className="relative">
                  <Avatar src={u?.avatar} name={info.name} size="xl" />
                  {info.muted && (
                    <span className="absolute bottom-0 right-0 px-2 py-0.5 rounded-lg bg-rose-600 text-[10px] font-bold text-white">
                      مكتوم
                    </span>
                  )}
                </div>
                <span className="text-xs font-medium text-zinc-200">{info.name}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive Call Controls */}
      <div className="relative z-10 pb-8 pt-6 px-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent flex flex-wrap items-center justify-center gap-3 sm:gap-5">
        <button type="button" onClick={toggleMute} className="flex flex-col items-center gap-1.5 min-w-[54px]">
          <div
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center border transition-colors ${
              muted
                ? 'bg-white text-black border-white'
                : 'bg-zinc-900/90 text-white border-zinc-700 hover:bg-zinc-800'
            }`}
          >
            <MicIcon className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <span className="text-[11px] text-zinc-300 whitespace-nowrap">{muted ? 'إلغاء الكتم' : 'كتم'}</span>
        </button>

        <button type="button" onClick={toggleCamera} className="flex flex-col items-center gap-1.5 min-w-[54px]">
          <div
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center border transition-colors ${
              cameraOff || screenSharing
                ? 'bg-zinc-900/90 text-zinc-400 border-zinc-700 hover:bg-zinc-800'
                : 'bg-white text-black border-white'
            }`}
          >
            <VideoCallIcon className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <span className="text-[11px] text-zinc-300 whitespace-nowrap">
            {screenSharing ? 'الكاميرا' : cameraOff ? 'فتح الكاميرا' : 'قفل الكاميرا'}
          </span>
        </button>

        <button type="button" onClick={() => void toggleScreenShare()} className="flex flex-col items-center gap-1.5 min-w-[60px]">
          <div
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center border transition-colors ${
              screenSharing
                ? 'bg-emerald-500 text-white border-emerald-400 shadow-lg shadow-emerald-950/50'
                : 'bg-zinc-900/90 text-white border-zinc-700 hover:bg-zinc-800'
            }`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5 sm:w-6 sm:h-6">
              <rect x="2.5" y="4" width="19" height="13" rx="2.5" />
              <path strokeLinecap="round" d="M8 20h8M12 17v3" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 13V8.5m0 0-2 2m2-2 2 2" />
            </svg>
          </div>
          <span className="text-[11px] text-zinc-300 whitespace-nowrap">
            {screenSharing ? 'إيقاف الشاشة' : 'مشاركة الشاشة'}
          </span>
        </button>

        {!cameraOff && !screenSharing && (
          <button type="button" onClick={switchCamera} className="flex flex-col items-center gap-1.5 min-w-[54px]">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-zinc-900/90 hover:bg-zinc-800 text-white border border-zinc-700 flex items-center justify-center transition-colors">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5 sm:w-6 sm:h-6">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h3l2-2h6l2 2h3a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V9a2 2 0 012-2z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 13a2.5 2.5 0 014.3-1.7M14.5 13a2.5 2.5 0 01-4.3 1.7" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M14 10v1.8h-1.8M10 16v-1.8h1.8" />
              </svg>
            </div>
            <span className="text-[11px] text-zinc-300 whitespace-nowrap">تبديل</span>
          </button>
        )}

        <button type="button" onClick={() => setAddOpen(true)} className="flex flex-col items-center gap-1.5 min-w-[54px]">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-zinc-900/90 hover:bg-zinc-800 text-white border border-zinc-700 flex items-center justify-center transition-colors">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5 sm:w-6 sm:h-6">
              <circle cx="9" cy="8" r="3.5" />
              <path strokeLinecap="round" d="M3 19c0-3.2 2.7-5 6-5s6 1.8 6 5" />
              <path strokeLinecap="round" d="M19 8v6m-3-3h6" />
            </svg>
          </div>
          <span className="text-[11px] text-zinc-300 whitespace-nowrap">إضافة</span>
        </button>

        <button type="button" onClick={endCall} className="flex flex-col items-center gap-1.5 min-w-[54px]">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-colors shadow-lg shadow-rose-900/40">
            <PhoneIcon className="w-5 h-5 sm:w-6 sm:h-6 rotate-[135deg]" />
          </div>
          <span className="text-[11px] text-rose-400 whitespace-nowrap">فصل</span>
        </button>
      </div>

      {addOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          onClick={() => setAddOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-zinc-950 border border-zinc-800 rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-900">
              <h3 className="text-sm font-display font-bold text-white">إضافة شخص ثالث للمكالمة</h3>
              <button type="button" onClick={() => setAddOpen(false)} className="text-zinc-400">
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-2">
              {invitableUsers.length === 0 ? (
                <p className="text-xs text-zinc-400 text-center py-6">لا يوجد مستخدمون آخرون متاحون حالياً</p>
              ) : (
                invitableUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => addThirdParticipant(u)}
                    className="w-full flex items-center justify-between p-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800"
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar src={u.avatar} name={u.fullName} size="sm" />
                      <div className="text-right">
                        <p className="text-xs font-bold text-white">{u.fullName}</p>
                        <p className="text-[11px] text-zinc-400" dir="ltr">@{u.username}</p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-[#0095F6]">إضافة</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
