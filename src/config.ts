/** True when running on fixture data (`npm run dev:mock`). Never talks to Bambuddy. */
export const IS_MOCK = import.meta.env.VITE_MOCK === '1'

/** Everything Bambuddy serves lives under this prefix on the same origin. */
export const API_BASE = '/api/v1'

/** Default camera frame rate. MJPEG is heavy on cellular, so stay well below Bambuddy's 10. */
export const CAMERA_FPS = 5

/** Where the "Sign in again" button goes. The service worker never answers it (PLAN §8). */
export const SIGNIN_PATH = '/signin'
