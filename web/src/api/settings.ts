import client, { req } from './client';

export interface TimezoneSetting {
  timezone: string;
}

export interface SoundItem {
  kind: string;
  enabled: boolean;
  frequency: number;
  repeat: number;
  text?: string;
  audio?: string;
}

export interface SystemVoice {
  name: string;
  culture: string;
  gender: string;
  label: string;
}

export interface SoundConfig {
  volume: number;
  mode?: 'tone' | 'voice';
  rate?: number;
  voice?: string;
  items: SoundItem[];
}

export const settingsApi = {
  timezone: () => req<TimezoneSetting>(() => client.get('/settings/timezone')),
  updateTimezone: (timezone: string) => req<TimezoneSetting>(() => client.put('/settings/timezone', { timezone })),
  notifySounds: () => req<SoundConfig>(() => client.get('/settings/notify-sounds')),
  updateNotifySounds: (config: SoundConfig) => req<SoundConfig>(() => client.put('/settings/notify-sounds', config)),
  notifyVoices: () => req<{ voices: SystemVoice[] }>(() => client.get('/settings/notify-voices')),
  synthesizeNotify: (body: { text: string; voice: string; rate: number }) =>
    req<{ audio: string; voice: string }>(() => client.post('/settings/notify-sounds/synthesize', body, { timeout: 60_000 })),
};
