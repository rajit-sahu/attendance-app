/// <reference types="expo/types" />

// Expo inlines EXPO_PUBLIC_* variables from .env at build time (see .env.example).
declare namespace NodeJS {
  interface ProcessEnv {
    EXPO_PUBLIC_API_URL?: string;
  }
}
