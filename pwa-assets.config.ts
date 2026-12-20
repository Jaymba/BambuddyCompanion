import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// Renders the PNG icons in public/ from public/icon.svg. Run `npm run gen:icons`
// after changing the SVG, then commit the PNGs.
const background = '#0b0f14'

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background } },
  },
  images: ['public/icon.svg'],
})
