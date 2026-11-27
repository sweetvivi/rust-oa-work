// 站内信提示音：WebAudio 合成，按消息类型使用管理员配置的频率。
// 浏览器要求用户交互后才能出声，因此在首次点击/按键时解锁 AudioContext。

const STORAGE_KEY = 'rust_oa_notify_sound';

export interface SoundItem {
  kind: string;
  enabled: boolean;
  frequency: number;
  repeat: number;
  text?: string;
  audio?: string;
}

export const DEFAULT_PHRASES: Record<string, string> = {
  ticket_arrived: '您有新的工单',
  ticket_assist: '有人邀请您协助处理工单',
  ticket_assigned: '有工单指派给您',
  ticket_status: '工单进度有更新',
  ticket_urge: '有工单正在催办',
  ticket_urgent: '紧急工单，请尽快处理',
  ai_ops: '平台运营有新消息',
  system: '您有一条系统消息',
};

export interface SoundConfig {
  volume: number;
  mode?: 'tone' | 'voice';
  rate?: number;
  voice?: string;
  items: SoundItem[];
}

export const SOUND_LABELS: Record<string, string> = {
  ticket_arrived: '工单到达',
  ticket_assist: '协助邀请',
  ticket_assigned: '指派给我',
  ticket_status: '进度更新',
  ticket_urge: '催办',
  ticket_urgent: '紧急工单',
  ai_ops: '平台运营',
  system: '系统',
};

export const DEFAULT_SOUNDS: SoundConfig = {
  volume: 1,
  mode: 'tone',
  rate: 1,
  voice: '',
  items: [
    { kind: 'ticket_arrived', enabled: true, frequency: 880, repeat: 2, text: DEFAULT_PHRASES.ticket_arrived },
    { kind: 'ticket_assist', enabled: true, frequency: 740, repeat: 2, text: DEFAULT_PHRASES.ticket_assist },
    { kind: 'ticket_assigned', enabled: true, frequency: 660, repeat: 2, text: DEFAULT_PHRASES.ticket_assigned },
    { kind: 'ticket_status', enabled: true, frequency: 523, repeat: 1, text: DEFAULT_PHRASES.ticket_status },
    { kind: 'ticket_urge', enabled: true, frequency: 988, repeat: 3, text: DEFAULT_PHRASES.ticket_urge },
    { kind: 'ticket_urgent', enabled: true, frequency: 1319, repeat: 3, text: DEFAULT_PHRASES.ticket_urgent },
    { kind: 'ai_ops', enabled: true, frequency: 1047, repeat: 2, text: DEFAULT_PHRASES.ai_ops },
    { kind: 'system', enabled: true, frequency: 440, repeat: 1, text: DEFAULT_PHRASES.system },
  ],
};

let volume = DEFAULT_SOUNDS.volume;
let speechRate = 1;
let speechVoice = '';
let soundMode: 'tone' | 'voice' = 'tone';
let profiles = new Map(DEFAULT_SOUNDS.items.map((item) => [item.kind, item]));
let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (context) return context;
  const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  context = new Ctor();
  return context;
}

export function applySoundSettings(config: SoundConfig) {
  volume = config.volume;
  speechRate = normalizeRate(config.rate);
  speechVoice = config.voice || '';
  soundMode = config.mode === 'voice' ? 'voice' : 'tone';
  profiles = new Map(config.items.map((item) => [item.kind, item]));
}

function normalizeRate(rate?: number) {
  if (!rate || Number.isNaN(rate)) return 1;
  return Math.min(2, Math.max(0.5, rate));
}

/** 浏览器语音音量最高为 1，这里把滑块前半段抬高，避免听起来过轻。 */
function speechLevel(level: number) {
  const clamped = Math.min(1, Math.max(0.05, level));
  return Math.min(1, 0.78 + clamped * 0.22);
}

const FEMALE_VOICE = [/xiaoxiao/i, /晓晓/, /xiaoyi/i, /晓伊/, /xiaohan/i, /xiaomeng/i, /xiaorui/i, /xiaoxuan/i, /huihui/i, /慧慧/];

export function chineseVoices(): SpeechSynthesisVoice[] {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  return voices
    .filter((voice) => /zh|cmn|chinese/i.test(`${voice.lang} ${voice.name}`))
    .sort((a, b) => voiceScore(b) - voiceScore(a));
}

function voiceScore(voice: SpeechSynthesisVoice) {
  const name = voice.name.toLowerCase();
  let score = 0;
  if (/xiaoxiao|晓晓/.test(name)) score += 100;
  if (/xiaoyi|晓伊/.test(name)) score += 80;
  if (/xiaohan|xiaomeng|xiaorui|xiaoxuan/.test(name)) score += 60;
  if (/natural|online|神经|自然/.test(name)) score += 40;
  if (/huihui|慧慧/.test(name)) score += 20;
  if (/microsoft/.test(name)) score += 10;
  if (voice.lang.toLowerCase().startsWith('zh-cn')) score += 5;
  return score;
}

export function resolveVoice(name?: string): SpeechSynthesisVoice | null {
  const all = window.speechSynthesis?.getVoices() ?? [];
  if (name) {
    return all.find((voice) => voice.name === name) || null;
  }
  const voices = chineseVoices();
  for (const pattern of FEMALE_VOICE) {
    const found = voices.find((voice) => pattern.test(voice.name));
    if (found) return found;
  }
  return voices[0] || null;
}

export function chineseFemaleVoice(): SpeechSynthesisVoice | null {
  return resolveVoice();
}

export function phraseOf(kind: string, text?: string) {
  const value = text?.trim();
  return value || DEFAULT_PHRASES[kind] || DEFAULT_PHRASES.system;
}

/** 用浏览器语音接口播报。必须在发声前重新绑定音色，否则会被语言设置盖掉。 */
export function speakChinese(text: string, level = volume, rate = speechRate, voiceName = speechVoice) {
  const synth = window.speechSynthesis;
  const line = text.trim();
  if (!synth || !line) return false;
  const chosen = voiceName;
  const levelNow = level;
  const rateNow = rate;
  synth.cancel();
  window.setTimeout(() => {
    const utter = new SpeechSynthesisUtterance(line);
    const voice = resolveVoice(chosen);
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    } else {
      utter.lang = 'zh-CN';
    }
    utter.rate = normalizeRate(rateNow);
    utter.pitch = 1;
    utter.volume = speechLevel(levelNow);
    synth.resume();
    synth.speak(utter);
  }, 80);
  return true;
}

export function installAudioUnlock() {
  const unlock = () => {
    getContext()?.resume().catch(() => undefined);
    window.speechSynthesis?.getVoices();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  window.speechSynthesis?.addEventListener('voiceschanged', () => {
    window.speechSynthesis.getVoices();
  });
}

export function isSoundEnabled() {
  return localStorage.getItem(STORAGE_KEY) !== 'off';
}

export function setSoundEnabled(enabled: boolean) {
  localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
}

function playNotes(frequency: number, repeat: number, level: number) {
  const ctx = getContext();
  if (!ctx || ctx.state !== 'running') return;
  const count = Math.min(3, Math.max(1, repeat));
  const peak = Math.min(0.95, Math.max(0.25, level * 0.9));
  for (let index = 0; index < count; index += 1) {
    const start = ctx.currentTime + index * 0.28;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, start);
    master.gain.exponentialRampToValueAtTime(peak, start + 0.035);
    master.gain.exponentialRampToValueAtTime(peak * 0.45, start + 0.2);
    master.gain.exponentialRampToValueAtTime(0.0001, start + 0.48);
    master.connect(ctx.destination);

    const fundamental = ctx.createOscillator();
    fundamental.type = 'sine';
    fundamental.frequency.value = frequency;
    fundamental.connect(master);

    const overtone = ctx.createOscillator();
    const overtoneGain = ctx.createGain();
    overtone.type = 'sine';
    overtone.frequency.value = frequency * 2;
    overtoneGain.gain.setValueAtTime(0.0001, start);
    overtoneGain.gain.exponentialRampToValueAtTime(0.22, start + 0.02);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
    overtone.connect(overtoneGain).connect(master);

    fundamental.start(start);
    overtone.start(start);
    fundamental.stop(start + 0.5);
    overtone.stop(start + 0.16);
  }
}

let clip: HTMLAudioElement | null = null;

/** 播放已经生成的音频。这一路和视频相同，音量不会被浏览器朗读压低。 */
export function playStoredAudio(audio: string, level = volume) {
  const bytes = Uint8Array.from(atob(audio), (ch) => ch.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  if (clip) {
    clip.pause();
    URL.revokeObjectURL(clip.src);
  }
  const player = new Audio(url);
  player.volume = Math.min(1, Math.max(0.05, level));
  clip = player;
  player.play().catch(() => undefined);
  player.addEventListener('ended', () => URL.revokeObjectURL(url));
}

/** 按消息类型播放。内容以「紧急」开头时改用紧急工单的配置。 */
export function playNotifySound(kind = 'system', urgent = false) {
  if (!isSoundEnabled()) return;
  const key = urgent ? 'ticket_urgent' : kind;
  const profile = profiles.get(key) ?? (urgent ? undefined : profiles.get('system'));
  if (!profile?.enabled) return;
  if (soundMode === 'voice' && profile.audio) {
    playStoredAudio(profile.audio, volume);
    return;
  }
  if (soundMode === 'voice' && speakChinese(phraseOf(key, profile.text))) return;
  playNotes(profile.frequency, profile.repeat, volume);
}

/** 设置页试听，不受个人静音开关影响。 */
export function previewTone(frequency: number, repeat: number, peak: number) {
  const ctx = getContext();
  ctx?.resume().then(() => playNotes(frequency, repeat, peak)).catch(() => undefined);
}
