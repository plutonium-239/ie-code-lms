import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { apiClientPlugin } from '@lms/shared/api-client-plugin'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    svelte(),
    apiClientPlugin({
      output: 'src/api/api-client.ts',
      specDir: '../shared/spec',
    }),
  ],
})
