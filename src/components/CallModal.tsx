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
  ],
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
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [addOpen, setAddOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [hasRemoteMedia, setHasRemoteMedia] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const elapsedRef = useRef<number>(0);

  const isCaller = call.callerId === currentUser.id;

  useEffect(() => {
    const unsub = onValue(ref(db, `calls/${call.id}`), (snap) => {
      const val = snap.val() as CallSession | null;
      if (!val || val.status === 'ended') {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        pcRef.current?.close();
        onClose();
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
    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => {
        remoteStream.addTrack(track);
      });
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      setHasRemoteMedia(true);
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate) return;
      const candPath = isCaller ? 'callerCandidates' : 'calleeCandidates';
      const cRef = push(ref(db, `calls/${call.id}/webrtc/${candPath}`));
      set(cRef, JSON.stringify(event.candidate.toJSON())).catch(() => undefined);
    };

    const startMediaAndSignal = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: call.mode === 'video' ? { facingMode: 'user' } : false,
        });
        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const activeVideoSettings = stream.getVideoTracks()[0]?.getSettings?.();
        if (activeVideoSettings?.facingMode === 'environment') {
          setFacingMode('environment');
        }
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });
      } catch {
        // Proceed even if camera/mic blocked so signaling & UI still function
      }

      if (isCaller) {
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
          // Ignore SDP creation error if no media capabilities
        }
      }
    };

    startMediaAndSignal();

    const appliedCandidates = new Set<string>();
    const unsubWebrtc = onValue(ref(db, `calls/${call.id}/webrtc`), async (snap) => {
      const data = snap.val() as CallSession['webrtc'] | null;
      if (!data || pc.signalingState === 'closed') return;

      try {
        if (!isCaller && data.offer && !pc.currentRemoteDescription) {
          const offerDesc = JSON.parse(data.offer) as RTCSessionDescriptionInit;
          await pc.setRemoteDescription(new RTCSessionDescription(offerDesc));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await update(ref(db, `calls/${call.id}/webrtc`), {
            answer: JSON.stringify(answer),
          });
        }

        if (isCaller && data.answer && !pc.currentRemoteDescription) {
          const answerDesc = JSON.parse(data.answer) as RTCSessionDescriptionInit;
          await pc.setRemoteDescription(new RTCSessionDescription(answerDesc));
        }

        const remoteCandMap = isCaller ? data.calleeCandidates : data.callerCandidates;
        if (remoteCandMap && pc.currentRemoteDescription) {
          for (const [key, raw] of Object.entries(remoteCandMap)) {
            if (appliedCandidates.has(key)) continue;
            appliedCandidates.add(key);
            const cand = JSON.parse(raw) as RTCIceCandidateInit;
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
          }
        }
      } catch {
        // Ignore transient SDP race
      }
    });

    return () => {
      mounted = false;
      unsubWebrtc();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      pc.close();
    };
  }, [call.id, call.mode, isCaller]);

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

  useEffect(() => {
    if (!cameraOff && localVideoRef.current && streamRef.current) {
      localVideoRef.current.srcObject = streamRef.current;
      localVideoRef.current.play().catch(() => undefined);
    }
  }, [cameraOff, facingMode]);

  const toggleCamera = async () => {
    const next = !cameraOff;
    setCameraOff(next);
    streamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    await update(ref(db, `calls/${call.id}/participants/${currentUser.id}`), {
      cameraOff: next,
    });
  };

  const switchCamera = async () => {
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

  const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const secs = String(elapsed % 60).padStart(2, '0');

  const invitableUsers = users.filter(
    (u) => !u.isOfficial && !liveCall.participants?.[u.id]
  );

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950 flex flex-col justify-between">
      {/* Remote Stream & Local PiP */}
      <div className="absolute inset-0 overflow-hidden bg-gradient-to-b from-zinc-900 via-black to-zinc-950">
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`w-full h-full object-cover ${hasRemoteMedia && call.mode === 'video' ? 'opacity-100' : 'opacity-0'}`}
        />
        {!cameraOff && (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`absolute top-20 left-4 z-20 w-28 h-40 rounded-2xl object-cover border border-zinc-700 shadow-2xl bg-black ${
              facingMode === 'user' ? 'scale-x-[-1]' : ''
            }`}
          />
        )}
      </div>

      {/* Top Call Status */}
      <div className="relative z-10 pt-10 px-6 text-center space-y-2">
        <p className="text-xs text-zinc-400">
          {liveCall.mode === 'video' ? 'مكالمة فيديو مباشرة' : 'مكالمة صوتية فائقة النقاء'}
        </p>
        <h2 className="text-xl font-display font-bold text-white">
          {primaryOther?.fullName || 'مكالمة فلوستا'}
        </h2>
        <p className="text-sm font-mono-num text-emerald-400">
          {liveCall.status === 'ringing' ? 'جاري الاتصال...' : `${mins}:${secs}`}
        </p>
      </div>

      {/* Participants Center Stage */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-6 px-6">
        {participantEntries.map(([uid, info]) => {
          const u = usersMap[uid];
          return (
            <div key={uid} className="flex flex-col items-center gap-2">
              <div className="relative">
                <Avatar src={u?.avatar} name={info.name} size="xl" />
                {info.muted && (
                  <span className="absolute bottom-0 right-0 px-2 py-0.5 rounded-full bg-rose-600 text-[10px] text-white">
                    مكتوم
                  </span>
                )}
              </div>
              <span className="text-xs font-medium text-zinc-200">{info.name}</span>
            </div>
          );
        })}
      </div>

      {/* 4 Interactive Call Controls */}
      <div className="relative z-10 pb-10 px-6 flex items-center justify-center gap-4 sm:gap-6">
        <button type="button" onClick={toggleMute} className="flex flex-col items-center gap-1.5">
          <div
            className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors ${
              muted
                ? 'bg-white text-black border-white'
                : 'bg-zinc-900/90 text-white border-zinc-700 hover:bg-zinc-800'
            }`}
          >
            <MicIcon className="w-6 h-6" />
          </div>
          <span className="text-[11px] text-zinc-300">{muted ? 'إلغاء الكتم' : 'كتم الصوت'}</span>
        </button>

        <button type="button" onClick={toggleCamera} className="flex flex-col items-center gap-1.5">
          <div
            className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors ${
              cameraOff
                ? 'bg-zinc-900/90 text-zinc-400 border-zinc-700 hover:bg-zinc-800'
                : 'bg-white text-black border-white'
            }`}
          >
            <VideoCallIcon className="w-6 h-6" />
          </div>
          <span className="text-[11px] text-zinc-300">{cameraOff ? 'فتح الكاميرا' : 'قفل الكاميرا'}</span>
        </button>

        {!cameraOff && (
          <button type="button" onClick={switchCamera} className="flex flex-col items-center gap-1.5">
            <div className="w-14 h-14 rounded-full bg-zinc-900/90 hover:bg-zinc-800 text-white border border-zinc-700 flex items-center justify-center transition-colors">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-6 h-6">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h3l2-2h6l2 2h3a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V9a2 2 0 012-2z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 13a2.5 2.5 0 014.3-1.7M14.5 13a2.5 2.5 0 01-4.3 1.7" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M14 10v1.8h-1.8M10 16v-1.8h1.8" />
              </svg>
            </div>
            <span className="text-[11px] text-zinc-300">تبديل الكاميرا</span>
          </button>
        )}

        <button type="button" onClick={() => setAddOpen(true)} className="flex flex-col items-center gap-1.5">
          <div className="w-14 h-14 rounded-full bg-zinc-900/90 hover:bg-zinc-800 text-white border border-zinc-700 flex items-center justify-center transition-colors">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-6 h-6">
              <circle cx="9" cy="8" r="3.5" />
              <path strokeLinecap="round" d="M3 19c0-3.2 2.7-5 6-5s6 1.8 6 5" />
              <path strokeLinecap="round" d="M19 8v6m-3-3h6" />
            </svg>
          </div>
          <span className="text-[11px] text-zinc-300">إضافة شخص</span>
        </button>

        <button type="button" onClick={endCall} className="flex flex-col items-center gap-1.5">
          <div className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-colors shadow-lg shadow-rose-900/40">
            <PhoneIcon className="w-6 h-6 rotate-[135deg]" />
          </div>
          <span className="text-[11px] text-rose-400">فصل الاتصال</span>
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
