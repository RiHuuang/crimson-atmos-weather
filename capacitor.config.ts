import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.crimsonatmos.weather',
  appName: 'Crimson Atmos',
  webDir: 'dist',
  backgroundColor: '#0B0406',
  android: {
    allowMixedContent: true,
    backgroundColor: '#0B0406',
  },
};

export default config;
